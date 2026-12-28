/**
 * Схема → PNG вдвое крупнее. Картинка из SVG не видит ни шрифтов страницы, ни
 * токенов, поэтому то и другое кладём внутрь самого файла.
 */
const FONTS = [
  "medeo-sans-cyrillic",
  "medeo-sans-latin",
  "medeo-mono-cyrillic",
  "medeo-mono-latin",
];

const dataUrl = (b: Blob) =>
  new Promise<string>((ok) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.readAsDataURL(b);
  });

async function fontCss(): Promise<string> {
  const rules = [...document.styleSheets]
    .flatMap((s) => [...s.cssRules])
    .filter((r) => r instanceof CSSFontFaceRule)
    .map((r) => r.cssText);
  const out: string[] = [];
  for (const name of FONTS) {
    const rule = rules.find((r) => r.includes(name));
    if (!rule) continue;
    const data = await dataUrl(await (await fetch(`/fonts/${name}.woff2`)).blob());
    out.push(rule.replace(/url\([^)]*\)/, `url(${data})`));
  }
  return out.join("\n");
}

/** `box` — что попадёт в картинку: вся схема, даже если на экране её часть. */
export async function savePng(
  svg: SVGSVGElement,
  name: string,
  box: { x: number; y: number; w: number; h: number },
) {
  const { w: width, h: height } = box;
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute("viewBox", `${box.x} ${box.y} ${width} ${height}`);
  copy.querySelector("[data-world]")?.removeAttribute("transform");
  copy.setAttribute("width", String(width));
  copy.setAttribute("height", String(height));
  const live = getComputedStyle(svg);
  const used = new Set(svg.outerHTML.match(/--[\w-]+/g) ?? []);
  const vars = [...used].map((v) => `${v}:${live.getPropertyValue(v)}`).join(";");
  const style = document.createElementNS("http://www.w3.org/2000/svg", "style");
  style.textContent = `${await fontCss()}\nsvg{${vars}}`;
  copy.prepend(style);

  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(copy))}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width * 2;
  canvas.height = height * 2;
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const link = document.createElement("a");
  link.href = canvas.toDataURL("image/png");
  link.download = `${name}.png`;
  link.click();
}
