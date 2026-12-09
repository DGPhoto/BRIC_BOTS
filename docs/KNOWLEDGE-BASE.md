# Knowledge-base content and review

The knowledge base has two complementary layers:

| Layer | What it establishes | What it cannot establish |
|---|---|---|
| Local facility documents | Supplied local configurations, services and operating information | Live state or undocumented current changes |
| General scientific references | Technique principles, experimental trade-offs and analysis considerations | Accessories, software licences, bookings or service restrictions at BRIC |

## General microscopy references

The following English guides are included in both LASM and Core Facilities:

| Filename | Content |
|---|---|
| `general-microscopy-modalities.md` | Optical sectioning, contrast, numerical aperture and modality selection |
| `general-multicolour-fluorescence.md` | Spectral compatibility, bleed-through, controls and interpretation |
| `general-live-cell-time-lapse.md` | Culture environment, illumination, sampling and experiment requirements |
| `general-image-analysis.md` | Segmentation, measurements, tracking requirements and reproducibility |
| `general-imaging-service-brief.md` | A worksheet for preparing a facility consultation |

These contain usable reference text, not just links. They are concise, original editorial syntheses with linked sources, not verbatim copies of the source websites or full textbooks.
They do not supply a prepared answer to an individual test question or name a preferred BRIC instrument.
The material is a microscopy starting set; general reference coverage for other services remains to be developed.

External references include Nikon MicroscopyU, Evident, Leica Microsystems, ibidi, Pete Bankhead's Introduction to Bioimage Analysis, and QUAREP-LiMi's image-publication checklists.
Manufacturer educational material is used for general principles, not as evidence of a particular local configuration.
Product examples or settings in those external pages are not imported as BRIC specifications.

## Review status and provenance

The guides were prepared on 2026-12-09 and are marked `pending_facility_review`. This does not claim that BRIC staff have approved them.
The consultation worksheet is an editorial proposal rather than an official access policy.

Each `sources.json` entry records:

- `knowledge_type`: `general_reference` or `editorial_worksheet`.
- `review_status`: currently `pending_facility_review`.
- `source_urls`: references used in preparing the guide.
- `prepared`: date of editorial preparation.
- `retrieved`: date external references were accessed, where applicable.
- `provenance`: identifies the material as an editorial synthesis.

Metadata is included in indexed excerpts so the bot can distinguish general guidance from local specifications.
Review labels are descriptive metadata, not an automatic publication gate. Committed guides enter the deployed knowledge base after indexing and deployment.

Before marking a guide reviewed, a subject expert should check scientific statements, qualifications, source support and relevance. Record the reviewer and review date explicitly. A retrieval date is not a source publication date.
Local equipment facts need their own validated records. Do not silently convert an unknown feature into an absent feature, or a manufacturer's optional capability into an installed accessory.

## Maintain the guides

Edit the Markdown file in the relevant bot's `knowledge/` folder. Keep the two copies identical when they are intended to provide the same reference.
Update provenance and review metadata when the content changes. Then rebuild both affected indexes:

```bash
.venv/bin/python scripts/bots.py index lasm
.venv/bin/python scripts/bots.py index core-facilities
```

Review and commit the edited documents, source metadata and generated indexes together, then deploy using the normal publishing procedure.
No change to the model, reasoning settings or shared response instructions is needed.

General references improve the information available to the assistant. Their presence does not demonstrate answer quality: assess new questions and check source use, omissions, uncertainty and practical usefulness with facility experts.
