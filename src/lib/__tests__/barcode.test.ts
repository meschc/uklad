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
    const boxes = [box("UK-BOX-000001"), box("UK-BOX-000012")];

    // Act
    const found = findByCode(boxes, "  uk-box-000012 ");

    // Assert
    expect(found?.barcode).toBe("UK-BOX-000012");
  });

  it("находит паллету, набранную в русской раскладке", () => {
    // Arrange: «УК» с клавиатуры выглядит как «UK», но это другие буквы.
    const pallets = [box("UK-PLT-000003")];

    // Act
    const found = findByCode(pallets, "УК-PLT-000003");

    // Assert
    expect(found?.barcode).toBe("UK-PLT-000003");
  });

  it("не находит ничего по пустому коду", () => {
    // Arrange: у объекта без ярлыка штрихкод тоже пустой — совпадение «ничего с
    // ничем» вернуло бы первый попавшийся объект.
    const boxes = [box(""), box("UK-BOX-000001")];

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
    expect(normalizeCode("ук-box-1")).toBe("UK-BOX-1");
    expect(normalizeCode("УK-BOX-1")).toBe("UK-BOX-1");
    expect(normalizeCode("yk-box-1")).toBe("UK-BOX-1");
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
    expect(parseVehicle("UK-BOX-000012")).toBeNull();
    expect(parseVehicle("UK-PLT-000004")).toBeNull();
    expect(parseVehicle("4601234567890")).toBeNull();
  });

  it("отвергает слишком короткое", () => {
    expect(parseVehicle("UK-VEH-1")).toBeNull();
    expect(parseVehicle("")).toBeNull();
  });
});

describe("isLoadUnit", () => {
  it("паллета, короб и короб отгрузки грузятся", () => {
    expect(isLoadUnit("uk-plt-000004")).toBe(true);
    expect(isLoadUnit(" UK-BOX-000012 ")).toBe(true);
    expect(isLoadUnit("UK-OUT-000003")).toBe(true);
  });

  it("машина и чужие коды — нет", () => {
    expect(isLoadUnit(vehicleCode("А123ВС77"))).toBe(false);
    expect(isLoadUnit("4601234567890")).toBe(false);
  });
});

describe("номер тары без нулей слева", () => {
  it("пишется короче: UK-BOX-123", () => {
    expect(generateBoxBarcode(123)).toBe("UK-BOX-123");
    expect(generatePalletBarcode(1)).toBe("UK-PLT-1");
  });

  it("старый ярлык с нулями находит новый номер и наоборот", () => {
    expect(findByCode([box("UK-BOX-000012")], "UK-BOX-12")?.barcode).toBe("UK-BOX-000012");
    expect(findByCode([box("UK-BOX-12")], "uk-box-000012")?.barcode).toBe("UK-BOX-12");
  });

  it("не путает 12 и 120", () => {
    expect(findByCode([box("UK-BOX-120")], "UK-BOX-12")).toBeUndefined();
  });
});

// Обход столов 15.11: скан другой тары на приёмке предлагал завести товар.
describe("toteByCode", () => {
  const boxes = [{ barcode: "UK-BOX-000029" }];
  const pallets = [{ barcode: "UK-PLT-000004" }];
  it("код тары и паллеты узнаётся, регистр не важен", () => {
    expect(toteByCode(boxes, pallets, "uk-box-000029")).toBe(boxes[0]);
    expect(toteByCode(boxes, pallets, "UK-PLT-000004")).toBe(pallets[0]);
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
