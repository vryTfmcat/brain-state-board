const SVG_NS = "http://www.w3.org/2000/svg";

export type IconName =
  | "globe"
  | "target"
  | "refresh"
  | "file-text"
  | "palette"
  | "stamp"
  | "copy"
  | "arrow-up-right"
  | "sliders"
  | "rotate-ccw"
  | "x"
  | "chevron-down"
  | "chevron-right"
  | "note"
  | "check"
  | "plus"
  | "trash"
  | "layers";

function addEl(
  parent: SVGElement,
  tag: string,
  attrs: Record<string, string | number>,
): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  parent.appendChild(el);
  return el;
}

export function createIconSvg(name: IconName, size = 14): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", String(size));
  svg.setAttribute("height", String(size));
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.9");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("aria-hidden", "true");
  svg.classList.add("bsb-icon-svg");

  switch (name) {
    case "globe":
      addEl(svg, "circle", { cx: 12, cy: 12, r: 9 });
      addEl(svg, "path", { d: "M3.5 9.5h17M3.5 14.5h17" });
      addEl(svg, "path", { d: "M12 3c-2.6 2.8-3.8 5.8-3.8 9s1.2 6.2 3.8 9c2.6-2.8 3.8-5.8 3.8-9S14.6 5.8 12 3z" });
      break;
    case "target":
      addEl(svg, "circle", { cx: 12, cy: 12, r: 9 });
      addEl(svg, "circle", { cx: 12, cy: 12, r: 5 });
      addEl(svg, "circle", { cx: 12, cy: 12, r: 1.5, fill: "currentColor", stroke: "none" });
      break;
    case "refresh":
      addEl(svg, "path", { d: "M20 11a8 8 0 0 0-14.3-4.9L4 8" });
      addEl(svg, "path", { d: "M4 4v4h4" });
      addEl(svg, "path", { d: "M4 13a8 8 0 0 0 14.3 4.9L20 16" });
      addEl(svg, "path", { d: "M16 16h4v4" });
      break;
    case "file-text":
      addEl(svg, "path", { d: "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" });
      addEl(svg, "path", { d: "M14 3v5h5" });
      addEl(svg, "path", { d: "M9 13h6M9 17h4" });
      break;
    case "palette":
      addEl(svg, "path", {
        d: "M12 3a9 9 0 1 0 0 18c1.4 0 2.2-1 2.2-2.1 0-.6-.2-1.1-.6-1.5-.4-.4-.6-.9-.6-1.4 0-1.1.9-2 2-2h2.2a3.8 3.8 0 0 0 3.8-3.8C21 6.1 17 3 12 3z",
      });
      addEl(svg, "circle", { cx: 7.5, cy: 11.5, r: 1.1, fill: "currentColor", stroke: "none" });
      addEl(svg, "circle", { cx: 10.2, cy: 7.8, r: 1.1, fill: "currentColor", stroke: "none" });
      addEl(svg, "circle", { cx: 14.8, cy: 8.2, r: 1.1, fill: "currentColor", stroke: "none" });
      break;
    case "stamp":
      addEl(svg, "path", { d: "M6 19h12" });
      addEl(svg, "path", { d: "M5 15h14v2a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-2z" });
      addEl(svg, "path", { d: "M9 15v-2.6a3 3 0 0 1 .9-2.1A3.4 3.4 0 0 0 11 7.8a2.5 2.5 0 1 1 2 0 3.4 3.4 0 0 0 1.1 2.5 3 3 0 0 1 .9 2.1V15" });
      break;
    case "copy":
      addEl(svg, "rect", { x: 9, y: 9, width: 11, height: 11, rx: 2.5 });
      addEl(svg, "path", { d: "M5 15H4.5A1.5 1.5 0 0 1 3 13.5v-8A2.5 2.5 0 0 1 5.5 3h8A1.5 1.5 0 0 1 15 4.5V5" });
      break;
    case "arrow-up-right":
      addEl(svg, "path", { d: "M7 17L17 7" });
      addEl(svg, "path", { d: "M8 7h9v9" });
      break;
    case "sliders":
      addEl(svg, "path", { d: "M4 7h10M18 7h2M4 12h4M12 12h8M4 17h12" });
      addEl(svg, "circle", { cx: 16, cy: 7, r: 2 });
      addEl(svg, "circle", { cx: 10, cy: 12, r: 2 });
      addEl(svg, "circle", { cx: 18, cy: 17, r: 2 });
      break;
    case "rotate-ccw":
      addEl(svg, "path", { d: "M3 12a9 9 0 1 0 3-6.7L3 8" });
      addEl(svg, "path", { d: "M3 3v5h5" });
      break;
    case "x":
      addEl(svg, "path", { d: "M6 6l12 12M18 6L6 18" });
      break;
    case "chevron-down":
      addEl(svg, "path", { d: "M6 9l6 6 6-6" });
      break;
    case "chevron-right":
      addEl(svg, "path", { d: "M9 6l6 6-6 6" });
      break;
    case "note":
      addEl(svg, "path", { d: "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v9.8L15.3 20H5.5A1.5 1.5 0 0 1 4 18.5z" });
      addEl(svg, "path", { d: "M15 20v-4.5a.5.5 0 0 1 .5-.5H20" });
      addEl(svg, "path", { d: "M8 9h8M8 13h5" });
      break;
    case "check":
      addEl(svg, "path", { d: "M5 12.5l4.5 4.5L19 7.5" });
      break;
    case "plus":
      addEl(svg, "path", { d: "M12 5v14M5 12h14" });
      break;
    case "trash":
      addEl(svg, "path", { d: "M4 7h16" });
      addEl(svg, "path", { d: "M9 7V4.5A1.5 1.5 0 0 1 10.5 3h3A1.5 1.5 0 0 1 15 4.5V7" });
      addEl(svg, "path", { d: "M6.5 7l.8 12A1.8 1.8 0 0 0 9.1 20.7h5.8a1.8 1.8 0 0 0 1.8-1.7L17.5 7" });
      break;
    case "layers":
      addEl(svg, "path", { d: "M12 3l9 4.5-9 4.5-9-4.5L12 3z" });
      addEl(svg, "path", { d: "M3 12l9 4.5 9-4.5" });
      addEl(svg, "path", { d: "M3 16.5L12 21l9-4.5" });
      break;
  }

  return svg;
}
