# Dumbbell Chart

A Power BI custom visual that shows a before and an after for each item: last year's revenue and this year's for every customer, joined by a line. The length of the line is the change, and its colour is the direction.

## Fields

| Field | What to put in it |
| --- | --- |
| Category | One row for each value: customers, products, markets |
| From | The earlier value, such as last year's revenue |
| To | The later value, such as this year's revenue |
| Tooltips | Optional. More measures to show on hover |

## What you see

- A **hollow dot** is the earlier value and a **filled dot** the later one.
- **Blue** rows went up and **red** rows went down. Blue and red, not green and red, so that colour-blind readers can tell them apart; the arrow and the sign beside each row say the same thing without colour.
- Each row is labelled with its change, and its percentage change if you want it.
- An item with no earlier value is marked "new", and one with no later value "gone".

## Things to know

- **Most rows** (*Format > Rows*, 15 to begin with): with more items than this, the chart keeps the biggest movers, up or down, and says how many it has left out. Ordering by latest value keeps the largest instead.
- **Order:** by change, by percentage change, by latest value, or as the data arrives.
- **Draw** (*Format > Comparison*): *The values* runs each row from its earlier value to its later one. *Percentage change* starts every row from the same line, which shows the movement when the items differ so much in size that the changes are too small to see.
- **Higher is worse:** switch on for costs. It swaps the blue and red.
- The scale starts at zero when the values sit close enough to it, and otherwise fits them.
- Hover over a row for both values and the change. Click a row to filter the other visuals on the page; Ctrl+click for several.
- Up to 2,000 items are read.

## Format pane

- **Rows:** order, most rows.
- **Comparison:** draw the values or the percentage change; higher is worse.
- **Text and numbers:** change as a percentage too, text size, display units, decimal places.

## Exporting the data

Hover over the visual and a small download button appears in a corner. It saves the data the visual is showing as a CSV file, which opens in Excel: one column for each field, one row for each row of data, with the numbers unrounded.

- Power BI's own **Export data** and **Export to PDF** do not cover custom visuals that Microsoft has not certified, which is why the visual has a button of its own.
- **It has to be allowed.** A Power BI admin must switch on **Allow downloads from custom visuals** (Tenant settings, under *Power BI visuals*). It is off by default. Until then the button explains this instead of saving a file. In Power BI Desktop you also have to be signed in.
- Power BI asks you to confirm the download the first time.
- The file holds what the visual was given, which is the data after the report's filters and slicers, up to the visual's row limit. It is not the underlying rows of the model.
- Turn the button off, or move it to another corner, under *Format > Export data*.

## Rebuilding

Needs Node.js. Build from a local drive: npm does not work from a network path such as `\\server\share`.

```
npm install
npx pbiviz package
```

The packaged visual is written to `dist/`. Before sharing it more widely, replace the placeholder author name, email and support URL in `pbiviz.json`.
