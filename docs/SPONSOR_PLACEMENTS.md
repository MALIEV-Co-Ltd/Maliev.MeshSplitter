# Sponsorship placements

The slots in `frontend/src/ads.json` collapse until MALIEV supplies an approved bilingual sponsor. Both start empty. The landing placement follows the walkthrough. The editor placement sits below the parts list, outside the canvas and export controls.

To activate a placement, replace its `null` value with a record containing a sponsor name, a reviewed HTTPS destination, and an English and Thai headline and action. Use a preview to check the copy, destination, and mobile fit. Publish through the app's existing release workflow.

```json
{
  "sponsor": "Sponsor name",
  "url": "https://example.com/product",
  "en": { "headline": "English headline", "action": "View product" },
  "th": { "headline": "หัวข้อภาษาไทย", "action": "ดูสินค้า" }
}
```

The component labels each placement as advertising in the current language. Clicking opens a new tab so the editor stays open. The placement loads no external scripts or impressions, and receives no model or customer information. Clear the record to withdraw the placement.
