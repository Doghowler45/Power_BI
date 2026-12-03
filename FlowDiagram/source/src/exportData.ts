"use strict";

// An "Export data" button for a custom visual.
//
// Power BI's own export options do not cover custom visuals that are not certified, so the
// visual offers its own: a small button in a corner, shown while the pointer is over the
// visual, that downloads the data the visual was given as a CSV file. The download goes through
// Power BI's file download API, which the Power BI admin has to allow for the organisation
// ("Allow downloads from custom visuals"); when it is not allowed the button says so.
//
// This file is the same in every visual of the set. It needs, in capabilities.json, the
// ExportContent privilege and an "exportData" object with "show" and "corner".

import powerbi from "powerbi-visuals-api";
import { formattingSettings, FormattingSettingsService } from "powerbi-visuals-utils-formattingmodel";

import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import DataView = powerbi.DataView;
import PrimitiveValue = powerbi.PrimitiveValue;

export type ExportCell = string | number | boolean | Date | null | undefined;

export interface ExportTable {
    headers: string[];
    rows: ExportCell[][];
}

const CORNER_ITEMS: powerbi.IEnumMember[] = [
    { value: "topRight", displayName: "Top right" },
    { value: "bottomRight", displayName: "Bottom right" },
    { value: "topLeft", displayName: "Top left" },
    { value: "bottomLeft", displayName: "Bottom left" },
];

class ExportCard extends formattingSettings.SimpleCard {
    show = new formattingSettings.ToggleSwitch({
        name: "show",
        displayName: "Export button",
        description: "A small download button in a corner of the visual, shown while the pointer is over it. It saves the visual's data as a CSV file, which opens in Excel. It works once a Power BI admin has switched on \"Allow downloads from custom visuals\" for your organisation.",
        value: true,
    });
    corner = new formattingSettings.ItemDropdown({ name: "corner", displayName: "Corner", description: "Which corner the button sits in. Move it if it covers something.", items: CORNER_ITEMS, value: CORNER_ITEMS[0] });

    name: string = "exportData";
    displayName: string = "Export data";
    slices: Array<formattingSettings.Slice> = [this.show, this.corner];
}

class ExportSettings extends formattingSettings.Model {
    exportData = new ExportCard();
    cards = [this.exportData];
}

/** The data a visual was given, as a plain table: one column for each field, one row for each row of data. */
export function tableFromDataView(dataView: DataView | undefined): ExportTable | null {
    if (!dataView) return null;
    const table = dataView.table;
    if (table && table.columns && table.rows) {
        return { headers: table.columns.map((column) => column.displayName || ""), rows: table.rows.map((row) => row.slice() as ExportCell[]) };
    }
    const categorical = dataView.categorical;
    if (categorical) {
        const categories = categorical.categories || [];
        const values = categorical.values ? Array.from(categorical.values) : [];
        if (categories.length === 0 && values.length === 0) return null;
        // A measure split by a second field arrives once for each value of that field: name the column for both.
        const headers = categories.map((category) => category.source.displayName || "").concat(values.map((value) => {
            const group = value.source.groupName;
            const name = value.source.displayName || "";
            return group === undefined || group === null ? name : `${name} - ${group instanceof Date ? isoDate(group) : String(group)}`;
        }));
        const count = categories.length ? categories[0].values.length : values[0].values.length;
        const rows: ExportCell[][] = [];
        for (let i = 0; i < count; i++) {
            rows.push((categories.map((category) => category.values[i]) as PrimitiveValue[]).concat(values.map((value) => value.values[i])) as ExportCell[]);
        }
        return { headers, rows };
    }
    return null;
}

const two = (n: number): string => (n < 10 ? `0${n}` : String(n));

/** A date as 2026-10-01, with the time added only when it is not midnight. */
function isoDate(date: Date): string {
    if (isNaN(date.getTime())) return "";
    const day = `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    const hasTime = date.getHours() + date.getMinutes() + date.getSeconds() > 0;
    return hasTime ? `${day} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}` : day;
}

function cellText(value: ExportCell): string {
    if (value === null || value === undefined) return "";
    if (value instanceof Date) return isoDate(value);
    if (typeof value === "number") return isFinite(value) ? String(value) : "";
    if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
    // Text that a spreadsheet would run as a formula is made plain text, so a file cannot do anything when opened.
    // A sign on its own (a "+" or "-" operator column) and a plain signed number are harmless and are left as they are.
    const harmless = value.length === 1 || /^[+-]\d[\d,.]*%?$/.test(value);
    const text = /^[=+\-@\t\r]/.test(value) && !harmless ? `'${value}` : value;
    return /[",\r\n]/.test(text) || /^\s|\s$/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** The table as CSV text. It starts with a marker that tells Excel the file is UTF-8, so accents and symbols survive. */
export function toCsv(table: ExportTable): string {
    const lines = [table.headers.map(cellText).join(",")].concat(table.rows.map((row) => table.headers.map((_, column) => cellText(row[column])).join(",")));
    return String.fromCharCode(0xFEFF) + lines.join("\r\n") + "\r\n";
}

// Power BI's answers to "may this visual download a file?" (powerbi.PrivilegeStatus).
const ALLOWED = 0, NOT_DECLARED = 1, NOT_SUPPORTED = 2, DISABLED_BY_ADMIN = 3;

const ICON = "M8 1.5v8M4.5 6.5 8 10l3.5-3.5M2.5 12.5v1.5h11v-1.5";

export class ExportButton {
    private readonly service = new FormattingSettingsService();
    private settings = new ExportSettings();
    private readonly button: HTMLButtonElement;
    private readonly note: HTMLDivElement;
    private table: ExportTable | null = null;
    /** Set when the visual supplies its own table, which then replaces what is read from the data. */
    private ownTable = false;
    private inside = false;
    private noteTimer = 0;

    /**
     * @param fileName what the downloaded file is called, without ".csv": the visual's name
     * @param defaultCorner where the button sits until the report author chooses a corner
     */
    constructor(private readonly host: IVisualHost, private readonly container: HTMLElement, private readonly fileName: string, private readonly defaultCorner: string = "topRight") {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "exportData";
        button.title = "Export this visual's data as a CSV file";
        button.setAttribute("aria-label", button.title);
        const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        icon.setAttribute("viewBox", "0 0 16 16");
        icon.setAttribute("width", "14");
        icon.setAttribute("height", "14");
        const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
        path.setAttribute("d", ICON);
        path.setAttribute("fill", "none");
        path.setAttribute("stroke", "#1C1C1B");
        path.setAttribute("stroke-width", "1.6");
        path.setAttribute("stroke-linecap", "round");
        path.setAttribute("stroke-linejoin", "round");
        icon.appendChild(path);
        button.appendChild(icon);
        // Styled here, not in the stylesheet, so the one file is all a visual needs.
        const style: { [property: string]: string } = {
            position: "absolute", "z-index": "1000", width: "24px", height: "24px", padding: "0", margin: "0", display: "none",
            "align-items": "center", "justify-content": "center", "box-sizing": "border-box", cursor: "pointer",
            background: "rgba(255, 255, 255, 0.92)", border: "1px solid #C9C9C5", "border-radius": "4px", opacity: "0", transition: "opacity 120ms ease-out",
        };
        Object.keys(style).forEach((property) => button.style.setProperty(property, style[property], "important"));
        this.button = button;

        const note = document.createElement("div");
        note.className = "exportDataNote";
        const noteStyle: { [property: string]: string } = {
            position: "absolute", "z-index": "1000", display: "none", "max-width": "240px", padding: "5px 8px", "box-sizing": "border-box",
            font: '11px "Segoe UI", wf_segoe-ui_normal, helvetica, arial, sans-serif', "line-height": "1.35", color: "#1C1C1B", "text-align": "left",
            background: "#FFFFFF", border: "1px solid #C9C9C5", "border-radius": "4px", "box-shadow": "0 2px 8px rgba(0, 0, 0, 0.18)",
        };
        Object.keys(noteStyle).forEach((property) => note.style.setProperty(property, noteStyle[property], "important"));
        this.note = note;

        // The button is faint while the pointer is over the visual, solid when it is over the
        // button or the button has keyboard focus, and not there otherwise.
        container.addEventListener("mouseenter", () => this.reveal(true));
        container.addEventListener("mouseleave", () => this.reveal(false));
        button.addEventListener("mouseenter", () => this.fade("1"));
        button.addEventListener("mouseleave", () => this.fade(this.inside ? "0.6" : "0"));
        button.addEventListener("focus", () => this.fade("1"));
        button.addEventListener("blur", () => this.fade(this.inside ? "0.6" : "0"));
        // A press on the button is not a press on the visual: it must not select or clear anything.
        button.addEventListener("mousedown", (event) => event.stopPropagation());
        button.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            this.export();
        });
        this.attach();
    }

    private attach(): void {
        // The corner is the visual's own corner, so the visual's element has to be what the button is placed against.
        if (window.getComputedStyle(this.container).position === "static") this.container.style.position = "relative";
        if (this.button.parentElement !== this.container) this.container.appendChild(this.button);
        if (this.note.parentElement !== this.container) this.container.appendChild(this.note);
    }

    private reveal(inside: boolean): void {
        this.inside = inside;
        this.fade(inside ? "0.6" : "0");
    }

    private fade(opacity: string): void {
        this.button.style.setProperty("opacity", opacity, "important");
    }

    /** Call on every update with the data the visual was given. */
    public update(dataView: DataView | undefined): void {
        this.settings = this.service.populateFormattingSettingsModel(ExportSettings, dataView);
        // Until a corner has been chosen in the Format pane, the visual's own preferred corner is used.
        const objects = dataView && dataView.metadata && dataView.metadata.objects;
        const chosen = objects && objects["exportData"] ? objects["exportData"]["corner"] : undefined;
        if (chosen === undefined || chosen === null) this.settings.exportData.corner.value = CORNER_ITEMS.find((item) => item.value === this.defaultCorner) || CORNER_ITEMS[0];
        if (!this.ownTable) this.table = tableFromDataView(dataView);
        this.refresh();
    }

    /**
     * For a visual whose content does not come from data fields (a table typed in by hand, for
     * instance): the table to export. Call after `update`.
     */
    public setTable(table: ExportTable | null): void {
        this.ownTable = true;
        this.table = table;
        this.refresh();
    }

    private refresh(): void {
        this.attach();
        const card = this.settings.exportData;
        const hasData = !!this.table && this.table.rows.length > 0 && this.table.headers.length > 0;
        this.button.style.setProperty("display", card.show.value && hasData ? "flex" : "none", "important");
        const corner = String(card.corner.value && card.corner.value.value);
        const bottom = corner === "bottomRight" || corner === "bottomLeft", left = corner === "topLeft" || corner === "bottomLeft";
        [this.button, this.note].forEach((node, i) => {
            const inset = i === 0 ? "4px" : "32px";
            node.style.setProperty("top", bottom ? "auto" : inset, "important");
            node.style.setProperty("bottom", bottom ? inset : "auto", "important");
            node.style.setProperty("left", left ? "4px" : "auto", "important");
            node.style.setProperty("right", left ? "auto" : "4px", "important");
        });
    }

    /** Adds the "Export data" card to the visual's Format pane. */
    public addCard(model: powerbi.visuals.FormattingModel): powerbi.visuals.FormattingModel {
        const own = this.service.buildFormattingModel(this.settings);
        return { ...model, cards: (model.cards || []).concat(own.cards || []) };
    }

    private say(message: string): void {
        this.note.textContent = message;
        this.note.style.setProperty("display", "block", "important");
        window.clearTimeout(this.noteTimer);
        this.noteTimer = window.setTimeout(() => this.note.style.setProperty("display", "none", "important"), 7000);
    }

    private export(): void {
        const table = this.table;
        if (!table || table.rows.length === 0) return;
        const service = this.host.downloadService;
        if (!service || typeof service.exportVisualsContent !== "function") {
            this.say("Exporting is not available here. It works in Power BI Desktop and in the Power BI service.");
            return;
        }
        const download = (): void => {
            const file = `${this.fileName}.csv`;
            service.exportVisualsContent(toCsv(table), file, "csv", `Data from the ${this.fileName} visual`).then((done) => {
                if (done) this.say(`Saved ${table.rows.length.toLocaleString()} ${table.rows.length === 1 ? "row" : "rows"} to ${file}.`);
            }).catch(() => this.say("The file could not be saved."));
        };
        if (typeof service.exportStatus !== "function") {
            download();
            return;
        }
        service.exportStatus().then((status) => {
            const answer = status as unknown as number;
            if (answer === ALLOWED) download();
            else if (answer === DISABLED_BY_ADMIN) this.say('Downloads from custom visuals are switched off for your organisation. A Power BI admin can switch on "Allow downloads from custom visuals" in the tenant settings, under Power BI visuals.');
            else if (answer === NOT_SUPPORTED) this.say("Exporting is not supported here. It works in Power BI Desktop and in the Power BI service.");
            else if (answer === NOT_DECLARED) this.say("This version of the visual has not been given permission to download files.");
            else download();
        }).catch(() => download());
    }
}
