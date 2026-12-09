# Histology and Microscopy (Histocore) bot

Public bot ID: `histocore`  
After deployment: https://bots.brichpc.info/bots/histocore

## Supplied information

The user supplied the facility page as HTML on 2026-12-09. Its metadata reports modification on 2026-05-05.
The cleaned supplied page, including its original tables, is preserved in the bot's `source/` directory and indexed in `knowledge/`.

The bot covers:

- Service scope, BRIC/Finsen Laboratory collaboration and contacts.
- Project planning, the request-sheet step and the approximate one-month timeline with holiday/peak-period caveats.
- Tissue collection, processing, embedding, microtomy, staining, imaging and analysis workflow descriptions.
- Twelve equipment/service records, retaining their service-based or access-after-training category.
- Price tables associated with their actual instrument, user category and stated unit.
- General microscopy, multicolour fluorescence and image-analysis references already present in the project, retaining their pending-facility-review metadata.

No new manufacturer configuration has been inferred or added.

## Linked resources

The supplied content contains a PPMS booking link and email links, but no linked downloadable protocol, request sheet, manual or other additional document.
`bots/histocore/resource-report.json` records that result and the source snapshot hash.
No reservation was made and no email was sent. The bot can explain how to contact the facility but cannot perform those actions.

## Important interpretation boundaries

- Access-based equipment requires thorough training by Histocore staff. Physical presence is not independent user access.
- ASP300 S sample instructions are specific to their source context, not a universal fixation protocol.
- The source's typical section thickness and multiplex example are not guaranteed settings for every sample.
- The VS200 description does not enumerate its locally installed optical channels or all accessories.
- The page's wording about diagnostic/research reports does not establish clinical diagnostic accreditation.
- The Service price column says only `Price`, with a separate 15-minute minimum. Its billing basis needs confirmation; do not silently relabel it hourly.
- Other price tables explicitly state hourly units. Software and IHC/IF/RNAScope rows request an estimate.
- No separate price revision date is stated. The supplied snapshot is not a live quote or booking record.

## Maintain and publish

Edit the bot documents and source metadata, then regenerate its index:

```bash
.venv/bin/python scripts/bots.py index histocore
npm test
npm run check:bundle
```

Commit the intended changes and deploy through the normal workflow. The bot inherits shared response instructions and current global model settings.
It requires no separate database, API secret or ChatKit domain key.
Facility staff should validate scientific currency, service restrictions, price interpretation and answers to realistic project enquiries.
