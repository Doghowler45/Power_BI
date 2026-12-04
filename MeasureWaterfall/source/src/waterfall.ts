"use strict";

import { select, Selection } from "d3-selection";
import { scaleBand, scaleLinear } from "d3-scale";

import { inkOn } from "./colours";

export type BarKind = "base" | "step" | "subtotal" | "total";

export interface MeasureValue {
    /** Stable identifier, for example the measure's query name. */
    key: string;
    label: string;
    /** Null when the measure returns blank. */
    value: number | null;
    /**
     * Draw this step as a subtotal bar (for example a later year's result) instead of a change.
     * The bar shows the measure's own value and the following steps continue from it; if the
     * measure is blank it shows the running total.
     */
    subtotal?: boolean;
    /** With a Stack by field: the measure's value for each group, in the order of the groups. */
    parts?: (number | null)[];
}

/** One piece of a stacked base, subtotal or total bar. */
export interface BarSegment {
    /** Name of the group the segment stands for. */
    group: string;
    value: number;
    /** Levels the segment runs between. Positive values pile up from zero, negative ones down from it. */
    start: number;
    end: number;
}

/** A group in the stack: one value of the Stack by field, or several small ones pooled together. */
export interface StackGroup {
    name: string;
    /** Positions of the rows it stands for, in the data as it arrived. */
    members: number[];
}

/**
 * Picks the groups to stack, largest first. With more than `most`, the smallest are pooled
 * into one group named `otherLabel`, placed last, so no bar is cut into slivers.
 */
export function chooseGroups(names: string[], weights: number[], most: number, otherLabel: string): StackGroup[] {
    const ranked = names.map((_, index) => index).sort((a, b) => (weights[b] - weights[a]) || (a - b));
    const limit = Math.max(2, Math.round(most));
    if (ranked.length <= limit) return ranked.map((index) => ({ name: names[index], members: [index] }));
    return [...ranked.slice(0, limit - 1).map((index) => ({ name: names[index], members: [index] })), { name: otherLabel, members: ranked.slice(limit - 1) }];
}

export interface WaterfallBar {
    key: string;
    label: string;
    kind: BarKind;
    /** The bar's own value: the level for base and total bars, the change for a step. */
    value: number;
    /** Level the bar starts from and the level it reaches. */
    start: number;
    end: number;
    /** True when the source measure was blank and has been treated as zero. */
    blank: boolean;
    /** Subtotal bars only: the level the preceding steps add up to. */
    expected?: number;
    /** Base, subtotal and total bars with a Stack by field: the pieces the bar is made of. */
    segments?: BarSegment[];
    /** Steps with a Stack by field: the change in each group, in the order of the groups. */
    parts?: number[];
}

/** True when a bar is drawn as a stack of segments. */
export function isStacked(bar: WaterfallBar): boolean {
    return !!bar.segments && bar.segments.length > 0;
}

/** The lowest and highest level a bar covers. A stack with losses in it reaches below zero and above its own net level. */
export function span(bar: WaterfallBar): [number, number] {
    if (!isStacked(bar)) return [Math.min(bar.start, bar.end), Math.max(bar.start, bar.end)];
    const ends = (bar.segments || []).map((segment) => segment.end);
    return [Math.min(0, ...ends), Math.max(0, ...ends)];
}

/** True when a subtotal's own value differs from what the steps before it add up to. */
export function hasGap(bar: WaterfallBar): boolean {
    if (bar.kind !== "subtotal" || bar.expected === undefined) return false;
    return Math.abs(bar.end - bar.expected) > Math.max(0.5, Math.abs(bar.end) * 1e-9);
}

/**
 * Turns one base value and an ordered list of step values into waterfall bars.
 * Each step starts where the previous bar ended; the optional total bar is the
 * base plus every step. Without a base measure the chart starts from zero.
 *
 * With `groups` (the values of a Stack by field), the base, subtotal and total bars also carry
 * the segments they are made of. The same sums are kept for each group: a group's piece of the
 * total is its piece of the base plus its piece of every step.
 */
export function buildBars(base: MeasureValue | null, steps: MeasureValue[], totalLabel: string, showTotal: boolean, groups: string[] = []): WaterfallBar[] {
    const bars: WaterfallBar[] = [];
    const stacked = groups.length > 0;
    const partsOf = (measure: MeasureValue): number[] => groups.map((_, g) => (measure.parts ? measure.parts[g] : null) ?? 0);
    const pile = (parts: number[]): BarSegment[] | undefined => {
        if (!stacked) return undefined;
        let up = 0;
        let down = 0;
        const segments: BarSegment[] = [];
        groups.forEach((group, g) => {
            const value = parts[g];
            if (!value) return;
            const start = value > 0 ? up : down;
            if (value > 0) up += value;
            else down += value;
            segments.push({ group, value, start, end: start + value });
        });
        return segments;
    };
    let running = 0;
    let runningParts = groups.map(() => 0);
    if (base) {
        const value = base.value ?? 0;
        runningParts = partsOf(base);
        bars.push({ key: base.key, label: base.label, kind: "base", value, start: 0, end: value, blank: base.value === null, segments: pile(runningParts) });
        running = value;
    }
    for (const step of steps) {
        if (step.subtotal) {
            const level = step.value ?? running;
            // A blank subtotal measure shows where the steps got to, group by group as well.
            if (step.value !== null) runningParts = partsOf(step);
            bars.push({ key: step.key, label: step.label, kind: "subtotal", value: level, start: 0, end: level, blank: false, expected: running, segments: pile(runningParts) });
            running = level;
            continue;
        }
        const value = step.value ?? 0;
        const parts = partsOf(step);
        runningParts = runningParts.map((level, g) => level + parts[g]);
        bars.push({ key: step.key, label: step.label, kind: "step", value, start: running, end: running + value, blank: step.value === null, parts: stacked ? parts : undefined });
        running += value;
    }
    // A chart that already ends on a subtotal does not need a second, identical total bar.
    if (showTotal && bars.length > 0 && bars[bars.length - 1].kind !== "subtotal") {
        bars.push({ key: "__total__", label: totalLabel, kind: "total", value: running, start: 0, end: running, blank: false, segments: pile(runningParts) });
    }
    return bars;
}

export interface WaterfallOptions {
    width: number;
    height: number;
    baseColor: string;
    totalColor: string;
    increaseColor: string;
    decreaseColor: string;
    /** 0..0.8: share of each slot left empty between bars. */
    barGap: number;
    /** Corner radius of the bars in pixels; 0 gives square corners. */
    cornerRadius: number;
    showConnectors: boolean;
    connectorColor: string;
    showLabels: boolean;
    labelSize: number;
    labelColor: string;
    /** Prefix increases with "+" on step bars. */
    signedSteps: boolean;
    categorySize: number;
    categoryColor: string;
    showValueAxis: boolean;
    /** When false the value axis is cropped around the bars so small steps are easier to see. */
    startAtZero: boolean;
    axisColor: string;
    /** Short form for labels and axis ticks, for example "$74.7M". */
    formatShort: (value: number) => string;
    /** Full form for tooltips, for example "$74,700,000". */
    formatFull: (value: number, bar: WaterfallBar) => string;
    emptyMessage: string;
    /** With a Stack by field: the field's name, the groups in stacking order (bottom first) and a colour for each. */
    groupTitle?: string;
    groups?: string[];
    groupColors?: Map<string, string>;
    showLegend?: boolean;
    /** Write each segment's value inside it, where it fits. */
    segmentLabels?: boolean;
    /** Groups picked by clicking. While any are picked, the other segments are faded. */
    selected?: Set<string>;
}

export interface TooltipItem {
    displayName: string;
    value: string;
}

export interface WaterfallHandlers {
    showTooltip(items: TooltipItem[], event: MouseEvent, bar: WaterfallBar, group?: string): void;
    hideTooltip(): void;
    onContextMenu(bar: WaterfallBar | null, event: MouseEvent, group?: string): void;
    /** A segment or legend entry was clicked (`multi` when Ctrl was held), or the background (`group` null). */
    onSelect?(group: string | null, multi: boolean): void;
}

const SVG_NS = "http://www.w3.org/2000/svg";
const MINUS = "−";

/** Splits a label into at most `maxLines` lines that fit `maxChars`, adding an ellipsis if it is cut. */
export function wrapLabel(label: string, maxChars: number, maxLines: number): string[] {
    const limit = Math.max(3, Math.floor(maxChars));
    const words = label.split(/\s+/).filter((w) => w.length > 0);
    const lines: string[] = [];
    let current = "";
    for (const word of words) {
        const candidate = current ? `${current} ${word}` : word;
        if (candidate.length <= limit || !current) {
            current = candidate;
        } else {
            lines.push(current);
            current = word;
        }
    }
    if (current) lines.push(current);
    const clipped = lines.slice(0, maxLines).map((line) => (line.length > limit ? line.slice(0, limit - 1) + "…" : line));
    if (lines.length > maxLines) {
        const last = clipped[maxLines - 1];
        clipped[maxLines - 1] = (last.length >= limit ? last.slice(0, limit - 1) : last) + "…";
    }
    return clipped;
}

/**
 * Path for a bar with separately rounded top and bottom corners. Each radius is limited to
 * half the bar's width and half its height, so thin bars never bulge.
 */
export function roundedBarPath(x: number, y: number, width: number, height: number, topRadius: number, bottomRadius: number): string {
    const limit = Math.min(width / 2, height / 2);
    const t = Math.max(0, Math.min(topRadius, limit));
    const b = Math.max(0, Math.min(bottomRadius, limit));
    const right = x + width;
    const base = y + height;
    return [
        `M${x + t},${y}`,
        `H${right - t}`,
        t > 0 ? `A${t},${t} 0 0 1 ${right},${y + t}` : "",
        `V${base - b}`,
        b > 0 ? `A${b},${b} 0 0 1 ${right - b},${base}` : "",
        `H${x + b}`,
        b > 0 ? `A${b},${b} 0 0 1 ${x},${base - b}` : "",
        `V${y + t}`,
        t > 0 ? `A${t},${t} 0 0 1 ${x + t},${y}` : "",
        "Z",
    ].join("");
}

export class WaterfallChart {
    private readonly svg: Selection<SVGSVGElement, unknown, null, undefined>;
    private readonly axisLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly connectorLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly barLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly gapLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly labelLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly categoryLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly messageLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly legendLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly netLayer: Selection<SVGGElement, unknown, null, undefined>;
    private readonly segmentLabelLayer: Selection<SVGGElement, unknown, null, undefined>;

    constructor(container: HTMLElement) {
        const svgElement = document.createElementNS(SVG_NS, "svg") as SVGSVGElement;
        container.appendChild(svgElement);
        this.svg = select<SVGSVGElement, unknown>(svgElement).attr("class", "measureWaterfall");
        this.axisLayer = this.svg.append("g").attr("class", "axis");
        this.connectorLayer = this.svg.append("g").attr("class", "connectors");
        this.barLayer = this.svg.append("g").attr("class", "bars");
        this.segmentLabelLayer = this.svg.append("g").attr("class", "segmentLabels");
        this.netLayer = this.svg.append("g").attr("class", "nets");
        this.gapLayer = this.svg.append("g").attr("class", "gaps");
        this.legendLayer = this.svg.append("g").attr("class", "legend");
        this.labelLayer = this.svg.append("g").attr("class", "labels");
        this.categoryLayer = this.svg.append("g").attr("class", "categories");
        this.messageLayer = this.svg.append("g").attr("class", "messages");
    }

    public render(bars: WaterfallBar[], options: WaterfallOptions, handlers: WaterfallHandlers): void {
        const width = Math.max(1, options.width);
        const height = Math.max(1, options.height);
        this.svg.attr("width", width).attr("height", height).attr("viewBox", `0 0 ${width} ${height}`);
        this.svg.on("contextmenu", (event: MouseEvent) => {
            event.preventDefault();
            handlers.onContextMenu(null, event);
        });
        // A click on empty space lets go of whatever was picked.
        this.svg.on("click", () => {
            if (handlers.onSelect) handlers.onSelect(null, false);
        });

        this.messageLayer.selectAll("*").remove();
        if (bars.length === 0) {
            this.legendLayer.selectAll("*").remove();
            this.netLayer.selectAll("*").remove();
            this.segmentLabelLayer.selectAll("*").remove();
            this.axisLayer.selectAll("*").remove();
            this.connectorLayer.selectAll("*").remove();
            this.barLayer.selectAll("*").remove();
            this.gapLayer.selectAll("*").remove();
            this.labelLayer.selectAll("*").remove();
            this.categoryLayer.selectAll("*").remove();
            this.messageLayer
                .append("text")
                .attr("x", width / 2)
                .attr("y", height / 2)
                .attr("text-anchor", "middle")
                .attr("font-size", 12)
                .attr("fill", "#6B6B68")
                .text(options.emptyMessage);
            return;
        }

        // --- value range
        // Base and total bars start at zero, but only the level they reach counts when cropping.
        const levels = bars.flatMap((b) => {
            if (b.kind === "step") return [b.start, b.end];
            const reach = isStacked(b) ? span(b) : [];
            return b.expected === undefined ? [b.end, ...reach] : [b.end, b.expected, ...reach];
        });
        let low = Math.min(...levels);
        let high = Math.max(...levels);
        // A stack only reads truthfully from zero: on a cropped axis its bottom segment would look too small.
        const anyStacked = bars.some(isStacked);
        if (options.startAtZero || anyStacked || low === high) {
            low = Math.min(0, low);
            high = Math.max(0, high);
        } else {
            // Cropped axis: pad around the bars, but never crop past zero.
            const pad = (high - low) * 0.35;
            low = low >= 0 ? Math.max(0, low - pad) : low - pad;
            high = high <= 0 ? Math.min(0, high + pad) : high + pad;
        }
        if (low === high) high = low + 1;
        const cropped = low > 0 || high < 0;

        // --- layout
        const labelSize = options.labelSize;
        const categorySize = options.categorySize;
        const ticks = scaleLinear().domain([low, high]).ticks(5);
        const axisLabelWidth = options.showValueAxis
            ? Math.max(...ticks.map((t) => options.formatShort(t).length)) * 10 * 0.6 + 10
            : 0;
        // --- legend: one entry for each group, in stacking order, wrapped over up to three lines
        const groups = anyStacked ? (options.groups || []) : [];
        const colourOf = (group: string): string => (options.groupColors && options.groupColors.get(group)) || options.totalColor;
        const selected = options.selected && options.selected.size > 0 ? options.selected : null;
        const fade = (group: string): number => (selected && !selected.has(group) ? 0.3 : 1);
        const legendLineHeight = categorySize + 8;
        const legendItems: { name: string; text: string; x: number; line: number }[] = [];
        if (options.showLegend !== false && groups.length > 0) {
            let cursor = 8;
            let line = 0;
            for (const name of groups) {
                const text = name.length > 24 ? name.slice(0, 23) + "…" : name;
                const itemWidth = 15 + text.length * categorySize * 0.58 + 14;
                if (cursor > 8 && cursor + itemWidth > width - 8) {
                    cursor = 8;
                    line++;
                }
                if (line > 2) break;
                legendItems.push({ name, text, x: cursor, line });
                cursor += itemWidth;
            }
        }
        const legendHeight = legendItems.length ? (legendItems[legendItems.length - 1].line + 1) * legendLineHeight + 4 : 0;
        const legendEntries = this.legendLayer
            .selectAll<SVGGElement, (typeof legendItems)[number]>("g")
            .data(legendItems, (item) => item.name)
            .join("g")
            .attr("class", "entry")
            .attr("transform", (item) => `translate(${item.x},${6 + item.line * legendLineHeight})`)
            .attr("opacity", (item) => fade(item.name))
            .on("click", (event: MouseEvent, item) => {
                event.stopPropagation();
                if (handlers.onSelect) handlers.onSelect(item.name, event.ctrlKey || event.metaKey);
            });
        legendEntries.each(function (item) {
            const entry = select(this);
            entry.selectAll("*").remove();
            entry.append("rect").attr("width", 10).attr("height", 10).attr("rx", 2).attr("y", (categorySize - 10) / 2 + 1).attr("fill", colourOf(item.name));
            entry.append("text").attr("x", 15).attr("y", categorySize).attr("font-size", categorySize).attr("fill", options.categoryColor).text(item.text);
        });

        const margin = {
            top: legendHeight + (options.showLabels ? labelSize + 10 : 8),
            right: 8,
            left: 8 + axisLabelWidth,
            bottom: 0,
        };
        const plotWidth = Math.max(10, width - margin.left - margin.right);
        const x = scaleBand<string>()
            .domain(bars.map((b) => b.key))
            .range([margin.left, margin.left + plotWidth])
            .paddingInner(Math.min(0.8, Math.max(0, options.barGap)))
            .paddingOuter(0.15);
        const slot = x.step();
        const wrapped = bars.map((b) => wrapLabel(b.label, (slot - 6) / (categorySize * 0.56), 3));
        const categoryLines = Math.max(...wrapped.map((w) => w.length));
        margin.bottom = 8 + categoryLines * categorySize * 1.25 + 4;
        // Room for a value label under a bar that ends at or below the bottom of the range.
        const needsRoomBelow = options.showLabels && bars.some((b) => Math.min(b.start, b.end) <= low && b.value < 0);
        const plotBottom = height - margin.bottom - (needsRoomBelow ? labelSize + 6 : 0);
        const plotTop = margin.top;
        const y = scaleLinear().domain([low, high]).range([Math.max(plotTop + 10, plotBottom), plotTop]);
        const bandWidth = x.bandwidth();

        // --- axis, gridlines and baseline
        this.axisLayer.selectAll("*").remove();
        if (options.showValueAxis) {
            ticks.forEach((t) => {
                this.axisLayer
                    .append("line")
                    .attr("class", "grid")
                    .attr("x1", margin.left)
                    .attr("x2", margin.left + plotWidth)
                    .attr("y1", y(t))
                    .attr("y2", y(t))
                    .attr("stroke", options.axisColor)
                    .attr("stroke-opacity", 0.25)
                    .attr("stroke-width", 1);
                this.axisLayer
                    .append("text")
                    .attr("class", "tick")
                    .attr("x", margin.left - 6)
                    .attr("y", y(t) + 3.5)
                    .attr("text-anchor", "end")
                    .attr("font-size", 10)
                    .attr("fill", options.categoryColor)
                    .text(options.formatShort(t));
            });
        }
        const baselineValue = cropped ? (low > 0 ? low : high) : 0;
        this.axisLayer
            .append("line")
            .attr("class", "baseline")
            .attr("x1", margin.left)
            .attr("x2", margin.left + plotWidth)
            .attr("y1", y(baselineValue))
            .attr("y2", y(baselineValue))
            .attr("stroke", options.axisColor)
            .attr("stroke-width", 1)
            // A dashed baseline signals that the axis does not start at zero.
            .attr("stroke-dasharray", cropped ? "4 3" : null);

        // --- bars
        const colorFor = (b: WaterfallBar): string => {
            if (b.kind === "base") return options.baseColor;
            if (b.kind === "total" || b.kind === "subtotal") return options.totalColor;
            return b.value >= 0 ? options.increaseColor : options.decreaseColor;
        };
        // Base and total bars run from zero; on a cropped axis they are drawn from the edge of the plot.
        const clamp = (v: number) => Math.min(high, Math.max(low, v));
        // A stacked bar covers everything its segments reach, which is more than its net level when some are negative.
        const top = (b: WaterfallBar) => Math.min(y(clamp(span(b)[0])), y(clamp(span(b)[1])));
        const bottom = (b: WaterfallBar) => Math.max(y(clamp(span(b)[0])), y(clamp(span(b)[1])));
        const barX = (b: WaterfallBar) => x(b.key) ?? 0;

        const tooltipFor = (b: WaterfallBar, segment?: BarSegment): TooltipItem[] => {
            if (segment) {
                const items: TooltipItem[] = [
                    { displayName: options.groupTitle || "Segment", value: segment.group },
                    { displayName: b.label, value: options.formatFull(segment.value, b) },
                ];
                if (b.value !== 0) items.push({ displayName: "Share of the bar", value: `${((segment.value / b.value) * 100).toFixed(1)}%` });
                items.push({ displayName: `${b.label}, all together`, value: options.formatFull(b.value, b) });
                return items;
            }
            const items: TooltipItem[] = [{ displayName: b.label, value: b.blank ? "(blank)" : options.formatFull(b.value, b) }];
            if (b.kind === "step") {
                items.push({ displayName: "Running total", value: options.formatFull(b.end, b) });
                // Compare with the most recent level bar: the base, or the latest subtotal.
                const level = bars.slice(0, bars.indexOf(b)).reverse().find((o) => o.kind !== "step");
                if (level && level.value !== 0) {
                    const pct = (b.value / Math.abs(level.value)) * 100;
                    items.push({ displayName: `Change vs ${level.label}`, value: `${pct >= 0 ? "+" : MINUS}${Math.abs(pct).toFixed(1)}%` });
                }
                // With a Stack by field, the step itself stays one bar; its make-up is listed here.
                (b.parts || []).forEach((part, g) => {
                    if (part !== 0 && groups[g] !== undefined) items.push({ displayName: groups[g], value: `${part > 0 ? "+" : ""}${options.formatFull(part, b)}` });
                });
            }
            if (hasGap(b) && b.expected !== undefined) {
                items.push({ displayName: "Steps add up to", value: options.formatFull(b.expected, b) });
                items.push({ displayName: "Not explained by the steps", value: options.formatFull(b.end - b.expected, b) });
            }
            return items;
        };

        // Steps float, so all four corners are rounded. Base, subtotal and total bars stand on
        // the baseline, so only the end away from it is rounded.
        const barPath = (b: WaterfallBar): string => {
            const barTop = bottom(b) - top(b) < 1 ? top(b) - 0.5 : top(b);
            const barHeight = Math.max(1, bottom(b) - top(b));
            const r = Math.max(0, options.cornerRadius);
            if (b.kind === "step") return roundedBarPath(barX(b), barTop, bandWidth, barHeight, r, r);
            const pointsUp = b.end >= b.start;
            return roundedBarPath(barX(b), barTop, bandWidth, barHeight, pointsUp ? r : 0, pointsUp ? 0 : r);
        };

        // One mark for each plain bar, and one for each segment of a stacked bar. Segments sit
        // 2px apart so neighbours read as separate pieces; only the outermost one is rounded.
        interface Mark { key: string; bar: WaterfallBar; segment?: BarSegment; d: string; fill: string; top: number; height: number }
        const SEGMENT_GAP = 2;
        const marks: Mark[] = bars.flatMap((b): Mark[] => {
            if (!isStacked(b)) return [{ key: b.key, bar: b, d: barPath(b), fill: colorFor(b), top: top(b), height: bottom(b) - top(b) }];
            const segments = b.segments || [];
            const [reachLow, reachHigh] = span(b);
            const r = Math.max(0, options.cornerRadius);
            return segments.map((segment) => {
                const upward = segment.value > 0;
                let segmentTop = Math.min(y(segment.start), y(segment.end));
                let segmentBottom = Math.max(y(segment.start), y(segment.end));
                // Leave the gap on the side nearer zero, unless the segment is too thin to spare it.
                if (segment.start !== 0 && segmentBottom - segmentTop > SEGMENT_GAP + 1) {
                    if (upward) segmentBottom -= SEGMENT_GAP;
                    else segmentTop += SEGMENT_GAP;
                }
                const segmentHeight = Math.max(1, segmentBottom - segmentTop);
                const outermost = upward ? segment.end === reachHigh : segment.end === reachLow;
                return {
                    key: `${b.key}|${segment.group}`,
                    bar: b,
                    segment,
                    d: roundedBarPath(barX(b), segmentTop, bandWidth, segmentHeight, outermost && upward ? r : 0, outermost && !upward ? r : 0),
                    fill: colourOf(segment.group),
                    top: segmentTop,
                    height: segmentHeight,
                };
            });
        });

        this.barLayer
            .selectAll<SVGPathElement, Mark>("path")
            .data(marks, (m) => m.key)
            .join("path")
            .attr("class", (m) => `bar ${m.bar.kind}${m.segment ? " segment" : ""}`)
            .attr("d", (m) => m.d)
            .attr("fill", (m) => m.fill)
            .attr("opacity", (m) => (m.segment ? fade(m.segment.group) : 1))
            .on("mousemove", (event: MouseEvent, m) => handlers.showTooltip(tooltipFor(m.bar, m.segment), event, m.bar, m.segment ? m.segment.group : undefined))
            .on("mouseleave", () => handlers.hideTooltip())
            .on("click", (event: MouseEvent, m) => {
                if (!m.segment) return;
                event.stopPropagation();
                if (handlers.onSelect) handlers.onSelect(m.segment.group, event.ctrlKey || event.metaKey);
            })
            .on("contextmenu", (event: MouseEvent, m) => {
                event.preventDefault();
                event.stopPropagation();
                handlers.onContextMenu(m.bar, event, m.segment ? m.segment.group : undefined);
            });

        // --- the value of each segment, written inside it where there is room
        // A stack with losses in it reaches above its net level, and a line marks where the net is.
        const mixed = bars.filter((b) => isStacked(b) && (b.segments || []).some((s) => s.value < 0) && (b.segments || []).some((s) => s.value > 0));
        const struckThrough = (m: Mark): boolean => mixed.includes(m.bar) && Math.abs(m.top + m.height / 2 - y(clamp(m.bar.end))) < labelSize * 0.8;
        const segmentLabels = options.segmentLabels === false ? [] : marks
            .filter((m) => !!m.segment)
            .map((m) => ({ mark: m, text: options.formatShort((m.segment as BarSegment).value) }))
            // Left out where it does not fit, and where the net line would run through it.
            .filter((l) => l.mark.height >= labelSize + 4 && l.text.length * labelSize * 0.6 + 6 <= bandWidth && !struckThrough(l.mark));
        this.segmentLabelLayer
            .selectAll<SVGTextElement, (typeof segmentLabels)[number]>("text")
            .data(segmentLabels, (l) => l.mark.key)
            .join("text")
            .attr("x", (l) => barX(l.mark.bar) + bandWidth / 2)
            .attr("y", (l) => l.mark.top + l.mark.height / 2 + labelSize * 0.35)
            .attr("text-anchor", "middle")
            .attr("font-size", labelSize)
            .attr("fill", (l) => inkOn(l.mark.fill))
            .attr("opacity", (l) => fade((l.mark.segment as BarSegment).group))
            .text((l) => l.text);

        // --- the line that marks the net level of a stack with losses in it
        this.netLayer
            .selectAll<SVGLineElement, WaterfallBar>("line")
            .data(mixed, (b) => b.key)
            .join("line")
            .attr("x1", (b) => barX(b) - 3)
            .attr("x2", (b) => barX(b) + bandWidth + 3)
            .attr("y1", (b) => y(clamp(b.end)))
            .attr("y2", (b) => y(clamp(b.end)))
            .attr("stroke", options.labelColor)
            .attr("stroke-width", 2);

        // --- connectors: from the level each bar reaches to the start of the next bar
        const links = options.showConnectors ? bars.slice(0, -1).map((b, i) => ({ from: b, to: bars[i + 1] })) : [];
        this.connectorLayer
            .selectAll<SVGLineElement, (typeof links)[number]>("line")
            .data(links)
            .join("line")
            .attr("x1", (l) => barX(l.from) + bandWidth)
            .attr("x2", (l) => barX(l.to))
            .attr("y1", (l) => y(clamp(l.from.end)))
            .attr("y2", (l) => y(clamp(l.from.end)))
            .attr("stroke", options.connectorColor)
            .attr("stroke-width", 1);

        // --- a dashed mark on any subtotal whose own value differs from what the steps add up to
        const gaps = bars.filter((b) => hasGap(b));
        this.gapLayer
            .selectAll<SVGLineElement, WaterfallBar>("line")
            .data(gaps, (b) => b.key)
            .join("line")
            .attr("x1", (b) => barX(b) - 3)
            .attr("x2", (b) => barX(b) + bandWidth + 3)
            .attr("y1", (b) => y(clamp(b.expected ?? b.end)))
            .attr("y2", (b) => y(clamp(b.expected ?? b.end)))
            .attr("stroke", options.connectorColor)
            .attr("stroke-width", 1.5)
            .attr("stroke-dasharray", "4 3");

        // --- value labels
        const labelText = (b: WaterfallBar): string => {
            if (b.blank) return "–";
            const text = options.formatShort(b.value);
            return b.kind === "step" && options.signedSteps && b.value > 0 ? `+${text}` : text;
        };
        const labels = !options.showLabels ? [] : bars.map((b) => {
            // Increases and level bars are labelled above the bar; decreases below it when there is room.
            const below = b.value < 0 && bottom(b) + labelSize + 4 <= height - margin.bottom;
            return {
                bar: b,
                x: barX(b) + bandWidth / 2,
                y: below ? bottom(b) + labelSize + 2 : top(b) - 5,
            };
        });
        this.labelLayer
            .selectAll<SVGTextElement, (typeof labels)[number]>("text")
            .data(labels)
            .join("text")
            .attr("x", (l) => l.x)
            .attr("y", (l) => l.y)
            .attr("text-anchor", "middle")
            .attr("font-size", labelSize)
            .attr("font-weight", (l) => (l.bar.kind === "step" ? 400 : 600))
            .attr("fill", options.labelColor)
            .text((l) => labelText(l.bar));

        // --- category labels under the plot
        const categoryTop = height - margin.bottom + 8 + categorySize * 0.8;
        const names = this.categoryLayer
            .selectAll<SVGTextElement, WaterfallBar>("text")
            .data(bars, (b) => b.key)
            .join("text")
            .attr("text-anchor", "middle")
            .attr("font-size", categorySize)
            .attr("font-weight", (b) => (b.kind === "step" ? 400 : 600))
            .attr("fill", options.categoryColor);
        names.each(function (b, i) {
            const text = select(this);
            text.selectAll("tspan").remove();
            wrapped[i].forEach((line, lineIndex) => {
                text.append("tspan")
                    .attr("x", barX(b) + bandWidth / 2)
                    .attr("y", categoryTop + lineIndex * categorySize * 1.25)
                    .text(line);
            });
        });
    }
}
