import { fixKeyboardLayout } from "../emailTyping";
import { describe, expect, it } from "vitest";
import { makeProduct } from "./fixtures";
import {
  findByCode,
  findProduct,
  generateBoxBarcode,
  generatePalletBarcode,
  isLoadUnit,
  matchesProductCode,
  normalizeCode,
  parseHonestSignMock,
  parseVehicle,
  tareCode,
  toteByCode,
  vehicleCode,
} from "../barcode";

/**
 * Поиск по отсканированному коду — то место, где ошибка не видна.
 *
 * Экран не падает: он говорит «неизвестная тара», кладовщик пожимает плечами и
 * заводит вторую коробку на тот же товар. Поэтому проверяется не «находит ли
 * вообще», а те три случая, в которых сравнение расходится с реальностью:
 * грязный ввод, кириллическая раскладка и совпадение артикула с чужим
 * штрихкодом.
 */

const box = (barcode: string) => ({ id: barcode, barcode });
const product = (barcode: string, sku: string) => ({ id: barcode + sku, barcode, sku });

describe("findByCode", () => {
  it("находит тару, набранную грязно: пробелы и нижний регистр", () => {
    // Arrange
    const boxes = [box("T-1"), box("T-12")];

    // Act
    const found = findByCode(boxes, "  t-000012 ");

    // Assert
    expect(found?.barcode).toBe("T-12");
  });

  it("находит паллету, набранную в русской раскладке", () => {
    // Arrange: на наклейке латинская P, с клавиатуры набрали русскую П.
    const pallets = [box("P-3")];

    // Act
    const found = findByCode(pallets, "П-003");

    // Assert
    expect(found?.barcode).toBe("P-3");
  });

  it("не находит ничего по пустому коду", () => {
    // Arrange: у объекта без ярлыка штрихкод тоже пустой — совпадение «ничего с
    // ничем» вернуло бы первый попавшийся объект.
    const boxes = [box(""), box("T-1")];

    // Act
    const found = findByCode(boxes, "   ");

    // Assert
    expect(found).toBeUndefined();
  });
});

describe("findProduct", () => {
  it("артикул с русскими буквами находится и набранным, и после поля скана", () => {
    const products = [makeProduct({ sku: "УК-1001" }), makeProduct({ sku: "ФУТ-7" })];

    expect(findProduct(products, "УК-1001")).toBe(products[0]);
    // Поле скана переводит раскладку по клавишам: «УК» → «ER», «ФУТ» → «AEN».
    expect(findProduct(products, fixKeyboardLayout("УК-1001"))).toBe(products[0]);
    expect(findProduct(products, fixKeyboardLayout("фут-7"))).toBe(products[1]);
  });

  it("находит товар по штрихкоду", () => {
    // Arrange
    const products = [product("4600000000018", "SKU-1")];

    // Act
    const found = findProduct(products, "4600000000018");

    // Assert
    expect(found?.sku).toBe("SKU-1");
  });

  it("находит товар по артикулу — его набирают руками", () => {
    // Arrange
    const products = [product("4600000000018", "SKU-1")];

    // Act
    const found = findProduct(products, "sku-1");

    // Assert
    expect(found?.barcode).toBe("4600000000018");
  });

  it("при споре артикула со штрихкодом выигрывает штрихкод", () => {
    // Arrange: у первого товара артикул случайно совпал со штрихкодом второго.
    // Со сканера приходит именно штрихкод, и наклеен он на втором.
    const products = [product("4600000000018", "4600000000025"), product("4600000000025", "SKU-2")];

    // Act
    const found = findProduct(products, "4600000000025");

    // Assert
    expect(found?.sku).toBe("SKU-2");
  });
});

describe("matchesProductCode", () => {
  it("узнаёт товар и по штрихкоду, и по артикулу", () => {
    // Arrange
    const p = product("4600000000018", "SKU-1");

    // Act · Assert
    expect(matchesProductCode(p, "4600000000018")).toBe(true);
    expect(matchesProductCode(p, " sku-1 ")).toBe(true);
  });

  it("не узнаёт чужой код и не соглашается на пустой", () => {
    // Arrange
    const p = product("4600000000018", "SKU-1");

    // Act · Assert
    expect(matchesProductCode(p, "4600000000025")).toBe(false);
    expect(matchesProductCode(p, "")).toBe(false);
  });
});

describe("normalizeCode", () => {
  it("чинит кириллические варианты префикса", () => {
    // Arrange · Act · Assert: «УК», «УK» и «YK» — три способа промахнуться
    // мимо латинского «UK», и все три встречаются при ручном вводе.
    expect(normalizeCode("ук-out-1")).toBe("UK-OUT-1");
    expect(normalizeCode("УK-OUT-1")).toBe("UK-OUT-1");
    expect(normalizeCode("yk-out-1")).toBe("UK-OUT-1");
  });
});

/**
 * Погрузка: стол ждёт то машину, то тару. Перепутать их нельзя — иначе скан
 * короба молча станет «номером машины» и рейс уедет с чужим номером.
 */
describe("parseVehicle", () => {
  // Обход столов 15.11: «А123ВВ777» уходил в рейс как «F123DD777».
  it("латинские двойники букв номера — тот же номер кириллицей", () => {
    expect(parseVehicle("A123BB777")).toBe("А123ВВ777");
    expect(parseVehicle("А123ВВ777")).toBe("А123ВВ777");
    expect(parseVehicle("a123вв777")).toBe("А123ВВ777");
  });
  it("не номер РФ (есть буква без двойника) — как набрали", () => {
    expect(parseVehicle("Z123QW77")).toBe("Z123QW77");
  });
  it("читает QR машины и обратно собирает тот же номер", () => {
    expect(parseVehicle(vehicleCode("А123ВС77"))).toBe("А123ВС77");
  });

  it("принимает номер, набранный руками", () => {
    expect(parseVehicle(" а123вс77 ")).toBe("А123ВС77");
  });

  it("не принимает код тары и товара за машину", () => {
    expect(parseVehicle("T-12")).toBeNull();
    // Короткий номер тары похож на номер машины: буква и цифры.
    expect(parseVehicle("T-1234")).toBeNull();
    expect(parseVehicle("Р-1234")).toBeNull();
    expect(parseVehicle("P-4")).toBeNull();
    expect(parseVehicle("4601234567890")).toBeNull();
  });

  it("отвергает слишком короткое", () => {
    expect(parseVehicle("UK-VEH-1")).toBeNull();
    expect(parseVehicle("")).toBeNull();
  });
});

describe("isLoadUnit", () => {
  it("паллета, короб и короб отгрузки грузятся", () => {
    expect(isLoadUnit("p-000004")).toBe(true);
    expect(isLoadUnit(" T-12 ")).toBe(true);
    expect(isLoadUnit("UK-OUT-000003")).toBe(true);
  });

  it("машина и чужие коды — нет", () => {
    expect(isLoadUnit(vehicleCode("А123ВС77"))).toBe(false);
    expect(isLoadUnit("4601234567890")).toBe(false);
  });
});

describe("tareCode", () => {
  it("читает номер, набранный по-русски и через перевод раскладки", () => {
    // «Т-12» в поле скана приходит как «N-12», «П-12» — как «G-12», «Р-12» — «H-12».
    for (const raw of ["T-12", "т-12", "N-12", " t-0012 "]) expect(tareCode(raw)).toBe("T-12");
    for (const raw of ["P-5", "П-5", "Р-5", "G-5", "H-5"]) expect(tareCode(raw)).toBe("P-5");
  });
  it("артикулы, адреса и прежние номера — не номер тары", () => {
    for (const raw of ["TS-001", "T-12-BLK", "T-0", "1-2-3", "UK-P-7KQ2ZD12", "UK-BOX-12", "A-12"])
      expect(tareCode(raw)).toBeNull();
  });
  it("артикулы, похожие на номер тары, не склеиваются", () => {
    expect(normalizeCode("T-001")).not.toBe(normalizeCode("T-1"));
  });
});

describe("номер тары без нулей слева", () => {
  it("пишется короче: T-123", () => {
    expect(generateBoxBarcode(123)).toBe("T-123");
    expect(generatePalletBarcode(1)).toBe("P-1");
  });

  it("набранный с нулями номер находит тару", () => {
    expect(findByCode([box("T-12")], "T-12")?.barcode).toBe("T-12");
    expect(findByCode([box("T-12")], "t-000012")?.barcode).toBe("T-12");
  });

  it("не путает 12 и 120", () => {
    expect(findByCode([box("T-120")], "T-12")).toBeUndefined();
  });
});

// Обход столов 15.11: скан другой тары на приёмке предлагал завести товар.
describe("toteByCode", () => {
  const boxes = [{ barcode: "T-29" }];
  const pallets = [{ barcode: "P-4" }];
  it("код тары и паллеты узнаётся, регистр не важен", () => {
    expect(toteByCode(boxes, pallets, "t-000029")).toBe(boxes[0]);
    expect(toteByCode(boxes, pallets, "P-4")).toBe(pallets[0]);
  });
  it("код товара — не тара", () => {
    expect(toteByCode(boxes, pallets, "4600000000017")).toBeNull();
  });
});

// Прогон FBS 29.11: сборка не давала взять вторую футболку — повтор того же
// EAN считался «той же маркированной штукой», потому что разбор придумывал
// серийник из любой строки.
describe("parseHonestSignMock — маркировка или обычный штрихкод", () => {
  it("DataMatrix «Честного знака» — маркировка, серийник из кода", () => {
    const scan = parseHonestSignMock("0104601234500017215Abc-1");
    expect(scan.marked).toBe(true);
    expect(scan.gtin).toBe("04601234500017");
    expect(scan.serial).toBe("5Abc-1");
  });
  it("EAN-13 — не маркировка: у всех штук товара он один", () => {
    expect(parseHonestSignMock("4601234500017").marked).toBe(false);
    expect(parseHonestSignMock("  4601234500017 ").marked).toBe(false);
  });
});
