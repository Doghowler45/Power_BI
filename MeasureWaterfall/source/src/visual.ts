"use strict";

import powerbi from "powerbi-visuals-api";
import { FormattingSettingsService, formattingSettings } from "powerbi-visuals-utils-formattingmodel";
import { valueFormatter } from "powerbi-visuals-utils-formattingutils";
import "./../style/visual.less";

import VisualConstructorOptions = powerbi.extensibility.visual.VisualConstructorOptions;
import VisualUpdateOptions = powerbi.extensibility.visual.VisualUpdateOptions;
import IVisual = powerbi.extensibility.visual.IVisual;
import IVisualHost = powerbi.extensibility.visual.IVisualHost;
import IVisualEventService = powerbi.extensibility.IVisualEventService;
import ISelectionManager = powerbi.extensibility.ISelectionManager;
import ISelectionId = powerbi.visuals.ISelectionId;
import DataView = powerbi.DataView;

import { assignColours, OTHER_LABEL } from "./colours";
import { VisualFormattingSettingsModel } from "./settings";
import { buildBars, chooseGroups, MeasureValue, StackGroup, WaterfallBar, WaterfallChart, WaterfallOptions } from "./waterfall";

const DEFAULT_FORMAT = "#,0.##";
const UNIT_VALUES: { [key: string]: number } = { none: 1, thousands: 1e3, millions: 1e6, billions: 1e9 };

interface ParsedData {
    base: MeasureValue | null;
    steps: MeasureValue[];
    /** Format string of each measure, by key. */
    formats: Map<string, string>;
    selectionIds: Map<string, ISelectionId>;
    /** Query name of each step measure, by key: needed to save a per-measure setting. */
    queryNames: Map<string, string>;
    /** The Stack by field, when there is one: its name, and a name and selection id for each of its values. */
    stackTitle: string;
    rowNames: string[];
    rowIds: ISelectionId[];
}

/** Format-pane object and property that mark a step measure as a subtotal bar. */
const STEP_TYPE_OBJECT = "stepType";
const SUBTOTAL_PROPERTY = "subtotal";

export class Visual implements IVisual {
    private readonly host: IVisualHost;
    private readonly events: IVisualEventService;
    private readonly target: HTMLElement;
    private readonly selectionManager: ISelectionManager;
    private readonly formattingSettingsService: FormattingSettingsService;
    private readonly chart: WaterfallChart;
    private formattingSettings: VisualFormattingSettingsModel = new VisualFormattingSettingsModel();
    /** Names of the stack groups picked by clicking, and the selection ids each group stands for. */
    private selected: Set<string> = new Set();
    private groupIds: Map<string, ISelectionId[]> = new Map();
    /** Draws the chart again as it last was, after the picked groups change. */
    private redraw: () => void = () => undefined;

    constructor(options: VisualConstructorOptions) {
        this.host = options.host;
        this.events = options.host.eventService;
        this.target = options.element;
        this.formattingSettingsService = new FormattingSettingsService();
        this.selectionManager = this.host.createSelectionManager();
        this.chart = new WaterfallChart(this.target);
        // A bookmark, or a click elsewhere on the page, can change what is picked from outside.
        this.selectionManager.registerOnSelectCallback((ids: powerbi.extensibility.ISelectionId[]) => {
            const picked = (ids || []) as ISelectionId[];
            this.selected = new Set(Array.from(this.groupIds.keys()).filter((name) => (this.groupIds.get(name) || []).some((own) => picked.some((id) => own.equals(id)))));
            this.redraw();
        });
    }

    /** A segment or legend entry was clicked: pick that group (Ctrl adds to what is picked), and filter the page by it. */
    private pick(group: string | null, multi: boolean): void {
        if (group === null) {
            if (this.selected.size === 0) return;
            this.selected.clear();
        } else if (multi) {
            if (!this.selected.delete(group)) this.selected.add(group);
        } else {
            const onlyThis = this.selected.size === 1 && this.selected.has(group);
            this.selected.clear();
            if (!onlyThis) this.selected.add(group);
        }
        const ids = Array.from(this.selected).flatMap((name) => this.groupIds.get(name) || []);
        if (ids.length > 0) this.selectionManager.select(ids, false);
        else this.selectionManager.clear();
        this.redraw();
    }

    public update(options: VisualUpdateOptions): void {
        this.events.renderingStarted(options);
        try {
            const dataView = options.dataViews && options.dataViews[0];
            this.formattingSettings = this.formattingSettingsService.populateFormattingSettingsModel(VisualFormattingSettingsModel, dataView);
            const s = this.formattingSettings;
            const data = this.readMeasures(dataView);

            // One "show as subtotal" switch per step measure, saved against that measure.
            s.subtotals.slices = data.steps
                .filter((step) => data.queryNames.has(step.key))
                .map((step) => new formattingSettings.ToggleSwitch({
                    name: SUBTOTAL_PROPERTY,
                    displayName: step.label,
                    value: !!step.subtotal,
                    selector: { metadata: data.queryNames.get(step.key) },
                }));
            s.subtotals.visible = s.subtotals.slices.length > 0;

            // With a Stack by field, each measure arrives split by that field's values. The largest
            // become the segments; the rest are pooled as "Other".
            const stacked = data.rowNames.length > 0;
            s.stack.visible = stacked;
            const groups: StackGroup[] = stacked ? chooseGroups(data.rowNames, this.weights(data), Number(s.stack.maxSegments.value) || 7, OTHER_LABEL) : [];
            const pooled = (measure: MeasureValue): MeasureValue => ({
                ...measure,
                parts: groups.map((group) => {
                    const values = group.members.map((row) => (measure.parts ? measure.parts[row] : null)).filter((value): value is number => value !== null);
                    return values.length ? values.reduce((sum, value) => sum + value, 0) : null;
                }),
            });
            const groupNames = groups.map((group) => group.name);
            // Colours go by the field's own order, not by size, so a group keeps its colour when the sizes change.
            const kept = new Set(groups.filter((group) => group.members.length === 1 && group.name !== OTHER_LABEL).map((group) => group.name));
            const colourOrder = [...data.rowNames.filter((name) => kept.has(name)), OTHER_LABEL];
            const groupColors = assignColours(colourOrder, String(s.stack.source.value?.value) === "theme" ? "theme" : "builtIn", this.host.colorPalette);
            this.groupIds = new Map(groups.map((group) => [group.name, group.members.map((row) => data.rowIds[row]).filter((id) => !!id)]));
            this.selected = new Set(Array.from(this.selected).filter((name) => this.groupIds.has(name)));

            const totalLabel = (s.total.label.value || "").trim() || "Total";
            const bars = stacked
                ? buildBars(data.base ? pooled(data.base) : null, data.steps.map(pooled), totalLabel, s.total.show.value, groupNames)
                : buildBars(data.base, data.steps, totalLabel, s.total.show.value);

            // One unit for the whole chart so bars can be compared: chosen from the largest level shown.
            const largest = bars.reduce((m, b) => Math.max(m, Math.abs(b.start), Math.abs(b.end)), 0);
            const unitChoice = String(s.labels.units.value?.value ?? "auto");
            const unit = unitChoice === "auto"
                ? (largest >= 1e9 ? 1e9 : largest >= 1e6 ? 1e6 : largest >= 1e3 ? 1e3 : 1)
                : UNIT_VALUES[unitChoice] ?? 1;
            const decimals = Math.min(4, Math.max(0, Math.round(Number(s.labels.decimals.value) || 0)));
            // The total and the axis use the base measure's format, or the first step's if there is no base.
            const mainKey = data.base ? data.base.key : data.steps.length ? data.steps[0].key : "";
            const mainFormat = data.formats.get(mainKey) || DEFAULT_FORMAT;
            const short = valueFormatter.create({
                format: mainFormat,
                value: unit,
                precision: unit > 1 ? decimals : undefined,
                cultureSelector: this.host.locale,
            });
            const formatOf = (bar: WaterfallBar) => data.formats.get(bar.key) || mainFormat;

            const chartOptions: WaterfallOptions = {
                width: options.viewport.width,
                height: options.viewport.height,
                baseColor: s.bars.baseColor.value.value,
                totalColor: s.bars.totalColor.value.value,
                increaseColor: s.bars.increaseColor.value.value,
                decreaseColor: s.bars.decreaseColor.value.value,
                barGap: Math.min(80, Math.max(0, Number(s.bars.gap.value) || 0)) / 100,
                cornerRadius: Math.min(20, Math.max(0, Number(s.bars.cornerRadius.value) || 0)),
                showConnectors: s.bars.connectors.value,
                connectorColor: s.axis.color.value.value,
                showLabels: s.labels.show.value,
                labelSize: Number(s.labels.fontSize.value) || 11,
                labelColor: s.labels.color.value.value,
                signedSteps: s.labels.signed.value,
                categorySize: Number(s.category.fontSize.value) || 10,
                categoryColor: s.category.color.value.value,
                showValueAxis: s.axis.show.value,
                startAtZero: s.axis.startAtZero.value,
                axisColor: s.axis.color.value.value,
                formatShort: (value: number) => short.format(value),
                formatFull: (value: number, bar: WaterfallBar) => valueFormatter.format(value, formatOf(bar)),
                emptyMessage: "Add a Base measure and one or more Step measures",
                groupTitle: data.stackTitle,
                groups: groupNames,
                groupColors,
                showLegend: s.stack.legend.value,
                segmentLabels: s.stack.segmentLabels.value,
            };

            const idsOf = (group: string | undefined): ISelectionId[] => (group === undefined ? [] : this.groupIds.get(group) || []);
            const canInteract = !this.host.hostCapabilities || this.host.hostCapabilities.allowInteractions !== false;
            // The picked groups are read afresh on every draw, so a click only needs to draw again.
            this.redraw = () => this.chart.render(bars, { ...chartOptions, selected: this.selected }, {
                showTooltip: (items, event, bar, group) => {
                    const box = this.target.getBoundingClientRect();
                    const id = data.selectionIds.get(bar.key);
                    const ids = idsOf(group);
                    this.host.tooltipService.show({
                        coordinates: [event.clientX - box.left, event.clientY - box.top],
                        isTouchEvent: false,
                        dataItems: items,
                        identities: ids.length ? ids : id ? [id] : [],
                    });
                },
                hideTooltip: () => {
                    this.host.tooltipService.hide({ immediately: false, isTouchEvent: false });
                },
                onContextMenu: (bar, event, group) => {
                    const ids = idsOf(group);
                    const id = ids.length ? ids[0] : bar ? data.selectionIds.get(bar.key) : undefined;
                    this.selectionManager.showContextMenu(id ? id : {}, { x: event.clientX, y: event.clientY });
                },
                onSelect: (group, multi) => {
                    if (stacked && canInteract) this.pick(group, multi);
                },
            });
            this.redraw();
            this.events.renderingFinished(options);
        } catch (error) {
            this.events.renderingFailed(options, String(error));
        }
    }

    public getFormattingModel(): powerbi.visuals.FormattingModel {
        return this.formattingSettingsService.buildFormattingModel(this.formattingSettings);
    }

    /**
     * How much each value of the Stack by field matters, for choosing which become segments:
     * its size in the base, in every subtotal and in the final total.
     */
    private weights(data: ParsedData): number[] {
        return data.rowNames.map((_, row) => {
            const at = (measure: MeasureValue): number | null => (measure.parts ? measure.parts[row] : null);
            let running = data.base ? at(data.base) ?? 0 : 0;
            let weight = Math.abs(running);
            for (const step of data.steps) {
                const value = at(step);
                if (step.subtotal) {
                    if (step.value !== null) running = value ?? 0;
                    weight += Math.abs(running);
                } else running += value ?? 0;
            }
            return weight + Math.abs(running);
        });
    }

    /**
     * Reads each measure, keeping the order of the Steps field well. Without a Stack by field a
     * measure has one value; with one it has a value for each of the field's values, and the
     * measure's own value is their sum.
     */
    private readMeasures(dataView: DataView | undefined): ParsedData {
        const result: ParsedData = { base: null, steps: [], formats: new Map(), selectionIds: new Map(), queryNames: new Map(), stackTitle: "", rowNames: [], rowIds: [] };
        const columns = dataView && dataView.categorical && dataView.categorical.values;
        if (!columns) return result;

        const category = dataView.categorical.categories && dataView.categorical.categories[0];
        if (category && category.values) {
            result.stackTitle = category.source.displayName || "";
            result.rowNames = category.values.map((value) => (value === null || value === undefined || value === "" ? "(Blank)" : valueFormatter.format(value, category.source.format)));
            result.rowIds = category.values.map((_, row) => this.host.createSelectionIdBuilder().withCategory(category, row).createSelectionId());
        }

        columns.forEach((column, index) => {
            const source = column.source;
            const roles = source.roles || {};
            const parts = Array.from(column.values || []).map((raw) => (typeof raw === "number" && isFinite(raw) ? raw : null));
            const present = parts.filter((part): part is number => part !== null);
            const value = present.length ? present.reduce((sum, part) => sum + part, 0) : null;
            const key = `${index}:${source.queryName || source.displayName}`;
            const measure: MeasureValue = { key, label: source.displayName || "", value, parts };
            if (source.format) result.formats.set(key, source.format);
            if (source.queryName) {
                result.selectionIds.set(key, this.host.createSelectionIdBuilder().withMeasure(source.queryName).createSelectionId());
            }
            // A measure dropped in both wells counts as the base once, then as a step.
            if (roles["base"] && !result.base) {
                result.base = measure;
                if (roles["steps"]) result.steps.push({ ...measure, key: key + ":step" });
            } else if (roles["steps"]) {
                const stepType = source.objects && source.objects[STEP_TYPE_OBJECT];
                measure.subtotal = !!(stepType && stepType[SUBTOTAL_PROPERTY]);
                if (source.queryName) result.queryNames.set(key, source.queryName);
                result.steps.push(measure);
            }
        });
        return result;
    }
}
