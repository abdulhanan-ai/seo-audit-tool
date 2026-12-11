# SEO Audit Tool

A free, browser-based tool that checks a website's on-page SEO and presents the results as a clear score with specific, easy-to-follow recommendations — no sign-up, no installation, and no server.

**Live demo:** https://abdulhanan-ai.github.io/seo-audit-tool/

![Status](https://img.shields.io/badge/status-working-brightgreen)
![Built with](https://img.shields.io/badge/built%20with-HTML%20%7C%20CSS%20%7C%20JavaScript-blue)
![License](https://img.shields.io/badge/license-MIT-lightgrey)

## Features

- **One-click URL audit** — enter any website URL and get a full on-page SEO report in seconds.
- **22 weighted checks** across five categories: Basic SEO, Content, Images & Links, Technical, and Social.
- **Overall score (0–100) with a letter grade**, category score bars, and pass / warning / issue counts.
- **Actionable recommendations** — every check shows what was found and exactly how to fix it.
- **Smart fetching** — tries a direct request first, then automatically falls back through public CORS proxies.
- **Paste-HTML mode** — if a site blocks fetching, paste its page source for the same complete audit.
- **Report tools** — filter results (All / Passed / Warnings / Issues), copy the report, download it as a `.txt` file, or print it.
- **Recent-audit history** saved in your browser, plus one-click sample websites to try.
- **Fully responsive and accessible** — works on phones and desktops, with keyboard-friendly controls and screen-reader status announcements.
- **Private by design** — the audit runs entirely in your browser; nothing is uploaded to a server.

## What Gets Checked

| Category | Checks |
| --- | --- |
| **Basic SEO** | HTTPS, title tag & length, meta description & length, canonical URL, robots directives (noindex/nofollow), mobile viewport, character encoding, language attribute, favicon |
| **Content** | Exactly one H1, logical heading structure, word count, semantic HTML landmarks |
| **Images & Links** | Image alt-text coverage, internal links, external links, empty anchor text |
| **Technical** | HTML document size, fetch time, JSON-LD structured data validity |
| **Social** | Open Graph completeness, Twitter Card tags |

Scoring is weighted by importance: a passed check earns full points, a warning earns half, and a failure earns none.

## How It Works

1. You enter a URL. The tool fetches the page's HTML directly from your browser.
2. If the site blocks cross-origin requests (CORS), the tool retries through public CORS proxies (`api.allorigins.win`, `api.codetabs.com`, `corsproxy.io`), each with a timeout.
3. The HTML is parsed locally with `DOMParser` and all checks run on your device.
4. Results are rendered as a score ring, category bars, and per-check cards. All text extracted from the audited page is escaped before display, so a malicious page cannot inject scripts into the report.

## Tech Stack

- **HTML5** — semantic markup
- **CSS3** — custom properties, flexbox/grid, responsive layout, print stylesheet
- **Vanilla JavaScript** — no frameworks, no build step, no external dependencies or CDNs

## Run Locally

No build tools needed. Download this repository as a ZIP, extract it, and either open `index.html` directly in a browser or serve the folder:

```bash
cd seo-audit-tool
python3 -m http.server 8000
# then open http://localhost:8000
```

## Limitations

- Because the tool runs entirely in the browser, fetching depends on the target site's CORS policy. The built-in proxy fallbacks handle most sites, but some sites block all automated access — for those, use **Paste HTML** mode (`view-source:` → copy → paste).
- It audits the HTML as delivered by the server. Content rendered later by JavaScript on the target site (client-side rendering) may not be visible to the checks; paste-HTML mode with the rendered source can help there.
- Fetch time measures HTML download only, not full page rendering or Core Web Vitals.
- This is an on-page checker: it does not analyze backlinks, keyword rankings, or server configuration beyond what the HTML reveals.

## Roadmap

- [ ] Keyword density and readability analysis
- [ ] Broken-link detection for internal links
- [ ] PDF report export
- [ ] Compare two pages side by side
- [ ] Urdu language interface option

## Author

**Abdul Hanan** — Computer Science student at the University of Okara, interested in Android development, AI tools, and SEO.

## License

This project is open source under the [MIT License](LICENSE).
