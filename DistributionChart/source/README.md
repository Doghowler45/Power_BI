# Distribution Chart

A Power BI custom visual that shows how a measure is spread, not just its average: the margin of every customer in each segment, as a box plot with the individual points drawn over it.

## Fields

| Field | What to put in it |
| --- | --- |
| Points | One point for each value: customers, orders, products |
| Group | Optional. One row of the chart for each value, such as segment |
| Values | The measure whose spread you want to see, such as margin % |

With no Group field there is one row.

## Reading it

- **The box** covers the middle half of the points: from the lower quartile to the upper quartile.
- **The heavy line** in the box is the median, the value with half the points on each side. It is also written at the end of the row.
- **The whiskers** reach to the furthest points that are still within one and a half box-lengths of the box. Points beyond them are the outliers.
- **Each dot** is one point, nudged up or down a little so that dots with similar values do not hide each other. The nudge means nothing.
- A group with only one or two points has no box, just its points.

Each group's name shows how many points it holds.

## Things to know

- Groups are ordered by median, highest first; change that under *Format > Boxes and points*.
- Switch the points off for a plain box plot. They are left off anyway when the rows are too thin for them.
- Hover over a point for its name and value, and over a box for the group's median, quartiles and range. Click a point, or a box for its whole group, to filter the other visuals on the page.
- Up to 10,000 points are read.

## Format pane

- **Boxes and points:** order of groups, show every point, colour.
- **Text and numbers:** text size, display units, decimal places.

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
