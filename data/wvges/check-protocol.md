# Additional-window check, 2026-12-19

Question: on the next complete 500 ft interval starting at a printed hundred
below 1,900 ft on 4700101200, does the method with greater coverage also
deliver more readings within tolerance? Publish both results either way.

The two existing extraction algorithms and their parameters are fixed.
Only calibration changes: printed rules at 2,000 through 2,500 ft correspond
to rows 5828, 6231, 6633, 7037, 7439 and 7844. Track x = 331 to 832 px
with 16 px right drift. Generate and hash both scan-only LAS files before
inspecting the GR reference over this interval. Visually check registration
before scoring. If it fails, leave the interval unscored. This is a disjoint
window of a known public well, not an unseen well or a blind vendor trial.

Score on the existing 0.25 ft grid, with missing readings counting against
delivery and an inclusive 12.5 GAPI tolerance. No lag correction or clipping.

## Review queue check

On both frozen outputs for all three windows, allocate two of ten 50 ft
bands per file. Rank by count of missing or out-of-tolerance positions.
Compare against (a) the shallowest two bands and (b) most missing positions
first. Break ties toward shallower depths. Test how many **paired absolute
errors over 25 GAPI** fall in the selected bands. Also count missing
positions separately; neither objective is a surrogate for the other.
Use half-open bands except for the inclusive final endpoint. Publish per-file
counts and pooled numerators/denominators, not an average of percentages.

All methods in this simulation have the same two-band budget. Inkwell uses
the paired reference, the two simple ordering rules do not. This measures
concentration of known discrepancies, not detection by people, reviewer
speed, performance on unpaired scans or the number of distinct defects.
Data: West Virginia Geological and Economic Survey.
