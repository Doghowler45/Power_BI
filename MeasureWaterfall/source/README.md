# Measure Waterfall

A Power BI custom visual that draws a waterfall chart from measures alone. No category column is needed. Add one, and the base, subtotal and total bars are drawn as stacks.

## Fields

| Field | What to put in it |
| --- | --- |
| Base | One measure: the level the chart starts from, for example last year's profit. Optional; without it the chart starts at zero |
| Steps | One measure per step, in the order they should appear. A positive value goes up, a negative value goes down |
| Stack by | Optional. One field, such as product or market. The base, subtotal and total bars are then split into one segment for each of its values |

The final bar is worked out by the visual: base plus every step. Set its name under **Format > Total bar > Label**, or switch it off.

Each bar is named after its measure. To change a name, rename the measure in the field well (double-click it) rather than in the model.

## Chaining periods (FY25 to FY26 to FY27 and so on)

1. Put the first year's result in **Base**.
2. In **Steps**, add the drivers for the first change, then the next year's result measure, then the drivers for the next change, then the following year's result, and so on.
3. Open **Format > Subtotal bars** and switch on each year's result measure. It is then drawn as a full bar from zero, and the steps after it continue from it.

A subtotal bar shows its measure's own value. If that differs from what the steps before it add up to, a dashed line marks where the steps got to and the tooltip shows the unexplained difference. A subtotal measure that returns blank shows the running total instead. When the last bar is a subtotal, the automatic total bar is left out.

Measure names must be unique in a model, so a second set of drivers needs different names (for example `Volume FY27`). Rename them in the field well to show the same short name under both periods.

## Stacking the base, subtotal and total bars

Put a field in **Stack by**, for example Product. Each full bar (the base, every subtotal and the total) is then drawn as a stack with one segment for each product, and a legend appears along the top. The steps in between stay single bars showing the net change; hover over a step to see how much of it came from each product.

- **The measures must add up across the field.** The visual gets each measure once for each product and adds them to get the bar. That is right for amounts such as revenue, cost and profit. It is wrong for a ratio or a distinct count, where the parts do not add up to the whole.
- **The total is worked out product by product:** a product's segment in the total is its segment in the base plus its share of every step.
- **Clicking a segment or a legend entry filters the rest of the page** by that product. Ctrl+click adds another; click empty space to let go.
- **Small segments are pooled.** With more values than **Format > Stacked bars > Most segments** (7 by default, 8 at most), the smallest are pooled into one grey "Other" segment. Clicking it picks everything in it.
- **A loss hangs below zero.** A product with a negative value cannot sit inside a stack, so its segment is drawn below the baseline. The bar then reaches higher than its net level; a line across the bar marks the net, and the label above shows the net.
- **Colours** follow the field's own order, so a product keeps its colour when the sizes change. The built-in colours were checked to stay apart for colour-blind readers; **Format > Stacked bars > Colours** switches to the report theme's colours instead. The Base and Total colours under Format > Bars are not used while the bars are stacked.
- **A stacked chart always starts at zero**, whatever Format > Value axis > Start at zero says: on a cropped axis the bottom segment would look smaller than it is.
- **Format > Stacked bars** also switches off the legend, or the values written inside the segments. A value is left out where its segment is too small to hold it.

## Things to know

- A cost that should reduce the total must come through as a negative number. If your cost measure is positive, add a measure that negates it.
- A step whose measure is blank is treated as zero and labelled with a dash.
- All bars share one display unit (for example millions), chosen from the largest level on the chart. Change it under **Format > Value labels**.
- **Format > Value axis > Start at zero** is on by default. Switching it off crops the axis around the bars so small steps are easier to see; the baseline is then drawn dashed to show the axis is cropped.
- **Format > Bars > Rounded corners (px)** sets how rounded the bars are (default 4; 0 for square). Steps are rounded on all four corners; base, subtotal and total bars only at the end away from the baseline.
- **Format > Bars > Connector lines** switches the lines between bars on or off.
- Without a Stack by field the bars are measures rather than categories, so clicking a bar does not filter other visuals. Slicers and other visuals still filter the waterfall.

## Exporting the data

Use Power BI's own export: hover over the visual, choose **More options (...)** in its top corner, then **Export data**. The file holds the fields on the visual, after the report's filters and slicers.

## Rebuilding

Needs Node.js. Build from a local drive: npm does not work from a network path such as `\\server\share`.

```
npm install
npx pbiviz package
```

The packaged visual is written to `dist/`. Before sharing it more widely, replace the placeholder author name, email and support URL in `pbiviz.json`.
