# Single Cell Genomics bot

Public bot ID: `single-cells`  
After deployment: https://bots.brichpc.info/bots/single-cells

## Local knowledge

The user supplied the BRIC Single Cell Genomics page as an HTML file on 2026-12-09.
The page metadata reports modification on 2026-10-23; price examples report August 2026.

The bot includes:

- The supplied service description, responsibilities, experimental design, sample requirements, computational analysis, access, acknowledgement and contact information.
- Six technology cards transposed from the source comparison table without changing its wording.
- Price examples normalized by technology, sample/kit column and cost component. Values and apparent inconsistencies have not been silently corrected.
- Three complete PDF protocols already supplied in the project; their bytes match the linked downloads.
- A cleaned copy of the complete supplied page, with the original tables, in `bots/single-cells/source/`.

The technology cards cover Universal 3-prime, Flex/Apex, Parse, Smart-seq2/Patch-seq, Multiome and Visium HD. The page also links to Universal 5-prime documentation; a manufacturer link does not establish a separately validated BRIC workflow.

## Linked resources

The collection examined 51 distinct content URLs directly linked from the supplied page, plus relevant fixation-manual attachments and a planning workbook. Booking and email links were retained as contact/access information, not submitted or followed as actions.

[bots/single-cells/resource-report.json](../bots/single-cells/resource-report.json) records URLs, redirects, download status, hashes, representation and knowledge filenames.

The resulting references include:

- Three complete existing PDF documents: the cell-preparation guide and the two BRIC brain-nuclei isolation protocols.
- Two research article texts for which CC BY 4.0 licensing was verified; source, licence and author attribution are retained.
- Fifty-five short source-derived reference summaries, including product/support information, kit-specific manual identities and publication abstracts.

These representations are deliberately explicit. A summary is not a full manufacturer manual, a calculator workbook, or a full paper. Do not treat it as sufficient evidence for missing procedural steps or reagent settings.
The downloaded Visium planner was identified and summarized; its formulas were not evaluated.

Direct requests to 10x pages returned HTTP 429; readable official-page content was obtained through web retrieval for the summaries. PubMed/PMC cookie interstitials were not indexed. Exact linked publications were identified through NCBI bibliographic records, with abstract-based summaries where full text was not retrieved.
Some open-access full-text requests timed out. The report preserves those failures rather than labelling an abstract as a complete article.
This collection does not recursively mirror entire vendor support sites or download all publications cited inside linked papers.

## Version and source ambiguities

- The source contains both a human/mouse-only Flex description and rat-compatible Apex entries. Confirm the kit and version with the facility.
- The Parse links now describe v4 products, while linked fixation documentation includes v3. Do not combine their capacities or sample-preparation requirements silently.
- The link labelled low-input fixation v3 duplicates the standard nuclei-fixation v3 URL; a separate low-input v3 manual was not established.
- Old Visium product URLs redirect to a broader product family. This does not establish a change in the local service.
- The sequencing-kit link now displays NovaSeq X ordering information despite the original NovaSeq 6000 label. Confirm instrument/chemistry before using it.
- Brain-nuclei protocols are tissue-specific. Publication examples do not validate them for every sample.

## Update and publish

Edit the bot documents and their source metadata, then regenerate its index:

```bash
.venv/bin/python scripts/bots.py index single-cells
npm test
npm run check:bundle
```

Commit the intended files and deploy using the normal process. No new database, API secret, model change or domain key is required.
The bot inherits the shared response instructions and current global model settings.

Content fidelity, provenance and index inclusion can be checked automatically. Scientific currency, local ambiguities and answer quality still require review by the Single Cell Genomics facility.
