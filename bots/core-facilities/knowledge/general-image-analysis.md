# General image analysis: detection, measurement and reproducibility

Type: general scientific reference, not confirmation of installed BRIC software.
Prepared 2026-12-09. Editorial synthesis; facility review pending.

## Images are inputs to measurements

Segmentation identifies objects to measure. Thresholding separates pixels according to intensity; its success depends on image characteristics and assumptions. Selecting a threshold can bias results. An automated threshold is not inherently valid for every image. Inspect whether masks identify the intended objects rather than background or merged neighbours. [1]

## Define and validate the endpoint

Cell number, occupied area, fluorescence intensity and individual trajectories are distinct outputs. Define the required output before choosing acquisition and processing. Tracking adds an identity-over-time requirement beyond detecting objects in individual frames; this is a workflow requirement to validate, not an instrument capability inferred from a software name.

## Reproducible reporting

Document the processing sequence, software, parameters and changes to image data. Preserve access to images and workflows sufficient to understand and reproduce the measurements. Identify machine-learning models and provide appropriate validation examples; attractive output images alone are not validation. [2]

## Sources

[1] Pete Bankhead, Introduction to Bioimage Analysis, Thresholding: https://bioimagebook.github.io/chapters/2-processing/3-thresholding/thresholding.html

[2] QUAREP-LiMi, Community-developed checklists for publishing images and image analyses: https://quarep-limi.github.io/WG12_checklists_for_image_publishing/intro.html ; associated paper: https://doi.org/10.1038/s41592-023-01987-9
