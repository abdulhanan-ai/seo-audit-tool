'use strict';

/* ============================================================
   SEO Audit Tool — pure client-side on-page SEO checker.
   Fetches a page (direct, then CORS-proxy fallbacks) or accepts
   pasted HTML, runs weighted checks, and renders a scored report.
   ============================================================ */

var CATEGORIES = ['Basic SEO', 'Content', 'Images & Links', 'Technical', 'Social'];
var HISTORY_KEY = 'seo-audit-history';
var FETCH_TIMEOUT_MS = 12000;

/* ---------------- Pure helpers (also unit-tested in Node) ---------------- */

function normalizeUrl(input) {
  if (!input || typeof input !== 'string') return null;
  var value = input.trim();
  if (!value) return null;
  if (!/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(value)) {
    value = 'https://' + value;
  }
  try {
    var url = new URL(value);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (!url.hostname || url.hostname.indexOf('.') === -1 && url.hostname !== 'localhost') return null;
    return url.href;
  } catch (e) {
    return null;
  }
}

function escapeHtml(text) {
  return String(text == null ? '' : text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text, maxLength) {
  var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  if (value.length <= maxLength) return value;
  return value.slice(0, maxLength - 1).trimEnd() + '…';
}

function countWords(text) {
  var matches = String(text || '').match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

function formatBytes(bytes) {
  if (!isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function gradeForScore(score) {
  if (score >= 90) return { grade: 'A', note: 'Excellent — this page follows SEO best practices closely.' };
  if (score >= 75) return { grade: 'B', note: 'Good — a few improvements will make it stronger.' };
  if (score >= 60) return { grade: 'C', note: 'Average — several important items need attention.' };
  if (score >= 40) return { grade: 'D', note: 'Weak — fix the issues below to improve visibility.' };
  return { grade: 'F', note: 'Poor — this page is missing core SEO essentials.' };
}

function statusPoints(status) {
  if (status === 'pass') return 1;
  if (status === 'warn') return 0.5;
  return 0;
}

function calculateScores(checks) {
  var counts = { pass: 0, warn: 0, fail: 0 };
  var totalWeight = 0;
  var earned = 0;
  var byCategory = {};
  CATEGORIES.forEach(function (name) {
    byCategory[name] = { name: name, weight: 0, earned: 0, score: 0 };
  });

  checks.forEach(function (check) {
    counts[check.status] = (counts[check.status] || 0) + 1;
    var points = statusPoints(check.status) * check.weight;
    totalWeight += check.weight;
    earned += points;
    if (!byCategory[check.category]) {
      byCategory[check.category] = { name: check.category, weight: 0, earned: 0, score: 0 };
    }
    byCategory[check.category].weight += check.weight;
    byCategory[check.category].earned += points;
  });

  var categories = Object.keys(byCategory)
    .map(function (name) { return byCategory[name]; })
    .filter(function (cat) { return cat.weight > 0; });
  categories.forEach(function (cat) {
    cat.score = Math.round((cat.earned / cat.weight) * 100);
  });

  return {
    score: totalWeight ? Math.round((earned / totalWeight) * 100) : 0,
    counts: counts,
    categories: categories
  };
}

function buildReportText(result) {
  var lines = [];
  var grade = gradeForScore(result.score);
  lines.push('SEO AUDIT REPORT');
  lines.push('================');
  lines.push('URL: ' + (result.url || '(pasted HTML)'));
  lines.push('Date: ' + new Date(result.auditedAt).toLocaleString());
  lines.push('Overall score: ' + result.score + '/100 (Grade ' + grade.grade + ')');
  lines.push('Passed: ' + result.counts.pass + ' · Warnings: ' + result.counts.warn + ' · Issues: ' + result.counts.fail);
  lines.push('');
  lines.push('Category scores:');
  result.categories.forEach(function (cat) {
    lines.push('  ' + cat.name + ': ' + cat.score + '/100');
  });
  CATEGORIES.forEach(function (category) {
    var inCategory = result.checks.filter(function (c) { return c.category === category; });
    if (!inCategory.length) return;
    lines.push('');
    lines.push(category.toUpperCase());
    lines.push('-'.repeat(category.length));
    inCategory.forEach(function (check) {
      var mark = check.status === 'pass' ? '[PASS]' : check.status === 'warn' ? '[WARN]' : '[FAIL]';
      lines.push(mark + ' ' + check.title);
      lines.push('  Found: ' + check.detail);
      lines.push('  Recommendation: ' + check.recommendation);
    });
  });
  lines.push('');
  lines.push('Generated with SEO Audit Tool by Abdul Hanan.');
  return lines.join('\n');
}

/* ---------------- Fetching with CORS fallbacks ---------------- */

function fetchWithTimeout(url, timeoutMs) {
  var controller = new AbortController();
  var timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  return fetch(url, {
    signal: controller.signal,
    redirect: 'follow',
    headers: { 'Accept': 'text/html,application/xhtml+xml' }
  }).then(function (response) {
    clearTimeout(timer);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    return response.text();
  }, function (error) {
    clearTimeout(timer);
    throw error;
  });
}

function fetchPageHtml(url, onStatus) {
  var attempts = [
    { label: 'Connecting to the website directly…', target: url },
    { label: 'Direct connection blocked — trying backup route 1 of 4…', target: 'https://corsproxy.link/?url=' + encodeURIComponent(url) },
    { label: 'Trying backup route 2 of 4…', target: 'https://api.allorigins.win/raw?url=' + encodeURIComponent(url) },
    { label: 'Trying backup route 3 of 4…', target: 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(url) },
    { label: 'Trying backup route 4 of 4…', target: 'https://corsproxy.io/?url=' + encodeURIComponent(url) }
  ];
  var startedAt = Date.now();

  function tryAttempt(index) {
    if (index >= attempts.length) {
      return Promise.reject(new Error('fetch-failed'));
    }
    if (onStatus) onStatus(attempts[index].label);
    return fetchWithTimeout(attempts[index].target, FETCH_TIMEOUT_MS)
      .then(function (html) {
        if (!html || html.indexOf('<') === -1) throw new Error('empty-response');
        return { html: html, fetchTimeMs: Date.now() - startedAt };
      })
      .catch(function () { return tryAttempt(index + 1); });
  }

  return tryAttempt(0);
}

/* ---------------- The audit itself ---------------- */

function analyzeHtml(html, options) {
  options = options || {};
  var pageUrl = options.url || null;
  var fetchTimeMs = typeof options.fetchTimeMs === 'number' ? options.fetchTimeMs : null;
  var doc = new DOMParser().parseFromString(html, 'text/html');
  var checks = [];

  function add(category, title, status, weight, detail, recommendation) {
    checks.push({
      category: category, title: title, status: status,
      weight: weight, detail: detail, recommendation: recommendation
    });
  }

  function metaContent(selector) {
    var el = doc.querySelector(selector);
    var value = el ? (el.getAttribute('content') || '').trim() : '';
    return value || null;
  }

  /* ----- Basic SEO ----- */

  if (pageUrl && pageUrl.indexOf('https://') === 0) {
    add('Basic SEO', 'HTTPS', 'pass', 3,
      'The page is served over HTTPS.',
      'Keep the SSL certificate valid and redirect all HTTP traffic to HTTPS.');
  } else if (pageUrl) {
    add('Basic SEO', 'HTTPS', 'fail', 3,
      'The page uses plain HTTP (' + pageUrl + ').',
      'Install an SSL certificate and serve the site over HTTPS — browsers flag HTTP pages as "Not secure" and Google prefers HTTPS.');
  } else {
    add('Basic SEO', 'HTTPS', 'warn', 3,
      'Could not verify — no page URL was provided with the pasted HTML.',
      'Provide the page URL, and make sure the site is served over HTTPS.');
  }

  var title = (doc.title || '').trim();
  if (!title) {
    add('Basic SEO', 'Title tag', 'fail', 5,
      'No <title> tag found.',
      'Add a unique, descriptive title of 30–60 characters including your main keyword.');
  } else if (title.length >= 30 && title.length <= 60) {
    add('Basic SEO', 'Title tag', 'pass', 5,
      '"' + truncateText(title, 90) + '" (' + title.length + ' characters).',
      'Good length. Keep titles unique for every page.');
  } else {
    add('Basic SEO', 'Title tag', 'warn', 5,
      '"' + truncateText(title, 90) + '" (' + title.length + ' characters).',
      title.length < 30
        ? 'The title is short. Expand it toward 30–60 characters with descriptive keywords.'
        : 'The title is long and may be cut off in search results. Trim it to 30–60 characters.');
  }

  var description = metaContent('meta[name="description" i]');
  if (!description) {
    add('Basic SEO', 'Meta description', 'fail', 5,
      'No meta description found.',
      'Add a meta description of 120–160 characters that summarizes the page and invites clicks.');
  } else if (description.length >= 120 && description.length <= 160) {
    add('Basic SEO', 'Meta description', 'pass', 5,
      '"' + truncateText(description, 140) + '" (' + description.length + ' characters).',
      'Good length. Keep descriptions unique and compelling for every page.');
  } else {
    add('Basic SEO', 'Meta description', 'warn', 5,
      '"' + truncateText(description, 140) + '" (' + description.length + ' characters).',
      description.length < 120
        ? 'The description is short. Expand it toward 120–160 characters to use the full search-result space.'
        : 'The description is long and will likely be truncated in search results. Trim it to 120–160 characters.');
  }

  var canonicals = doc.querySelectorAll('link[rel="canonical" i]');
  if (canonicals.length === 1 && canonicals[0].getAttribute('href')) {
    add('Basic SEO', 'Canonical URL', 'pass', 3,
      'Canonical points to ' + truncateText(canonicals[0].getAttribute('href'), 100) + '.',
      'Make sure the canonical URL is the preferred, indexable version of this page.');
  } else if (canonicals.length > 1) {
    add('Basic SEO', 'Canonical URL', 'fail', 3,
      canonicals.length + ' canonical tags found — search engines may ignore all of them.',
      'Keep exactly one canonical tag pointing to the preferred URL.');
  } else {
    add('Basic SEO', 'Canonical URL', 'warn', 3,
      'No canonical tag found.',
      'Add <link rel="canonical"> pointing to this page\'s preferred URL to avoid duplicate-content confusion.');
  }

  var robots = (metaContent('meta[name="robots" i]') || '').toLowerCase();
  if (robots.indexOf('noindex') !== -1) {
    add('Basic SEO', 'Robots directives', 'fail', 4,
      'Meta robots contains "noindex" — this page is blocked from search results.',
      'Remove "noindex" if this page should appear in Google. Keep it only for private or duplicate pages.');
  } else if (robots.indexOf('nofollow') !== -1) {
    add('Basic SEO', 'Robots directives', 'warn', 4,
      'Meta robots contains "nofollow" — search engines will not follow links on this page.',
      'Remove "nofollow" unless you intentionally want to stop link equity flowing from this page.');
  } else {
    add('Basic SEO', 'Robots directives', 'pass', 4,
      robots ? 'Meta robots is "' + robots + '" — page is indexable.' : 'No restrictive robots meta tag — page is indexable by default.',
      'No action needed. Use "noindex" only on pages that must stay out of search results.');
  }

  var viewport = metaContent('meta[name="viewport" i]');
  if (viewport && /width\s*=\s*device-width/i.test(viewport)) {
    add('Basic SEO', 'Mobile viewport', 'pass', 3,
      'Viewport is set to "' + truncateText(viewport, 60) + '".',
      'Test the layout on real phones to confirm text is readable without zooming.');
  } else if (viewport) {
    add('Basic SEO', 'Mobile viewport', 'warn', 3,
      'Viewport exists ("' + truncateText(viewport, 60) + '") but does not use width=device-width.',
      'Use <meta name="viewport" content="width=device-width, initial-scale=1"> for proper mobile scaling.');
  } else {
    add('Basic SEO', 'Mobile viewport', 'fail', 3,
      'No viewport meta tag — the page will render zoomed-out on phones.',
      'Add <meta name="viewport" content="width=device-width, initial-scale=1"> in the <head>.');
  }

  var charsetMeta = doc.querySelector('meta[charset]');
  var charset = charsetMeta ? charsetMeta.getAttribute('charset') : null;
  if (!charset) {
    var equiv = metaContent('meta[http-equiv="content-type" i]');
    var match = equiv && equiv.match(/charset=([\w-]+)/i);
    charset = match ? match[1] : null;
  }
  if (charset) {
    add('Basic SEO', 'Character encoding', 'pass', 1,
      'Charset declared as ' + charset + '.',
      'UTF-8 is recommended so all languages and symbols display correctly.');
  } else {
    add('Basic SEO', 'Character encoding', 'warn', 1,
      'No charset declaration found.',
      'Add <meta charset="UTF-8"> as the first tag inside <head>.');
  }

  var lang = doc.documentElement ? doc.documentElement.getAttribute('lang') : null;
  if (lang) {
    add('Basic SEO', 'Language attribute', 'pass', 1,
      'Page language declared as "' + lang + '".',
      'Keep the lang value accurate — it helps search engines and screen readers.');
  } else {
    add('Basic SEO', 'Language attribute', 'warn', 1,
      'The <html> tag has no lang attribute.',
      'Add a lang attribute, e.g. <html lang="en"> or <html lang="ur">.');
  }

  var favicon = doc.querySelector('link[rel~="icon" i]');
  if (favicon && favicon.getAttribute('href')) {
    add('Basic SEO', 'Favicon', 'pass', 1,
      'Favicon found: ' + truncateText(favicon.getAttribute('href'), 80) + '.',
      'Use a clear, recognizable icon — it appears in tabs and search results.');
  } else {
    add('Basic SEO', 'Favicon', 'warn', 1,
      'No favicon link found.',
      'Add a favicon with <link rel="icon" href="/favicon.ico"> for a professional look in tabs and results.');
  }

  /* ----- Content ----- */

  var h1s = doc.querySelectorAll('h1');
  if (h1s.length === 1) {
    add('Content', 'H1 heading', 'pass', 4,
      'Exactly one H1: "' + truncateText(h1s[0].textContent, 90) + '".',
      'Keep one clear H1 that describes the page topic.');
  } else if (h1s.length === 0) {
    add('Content', 'H1 heading', 'fail', 4,
      'No H1 heading found.',
      'Add one H1 that clearly states the main topic of the page.');
  } else {
    add('Content', 'H1 heading', 'warn', 4,
      h1s.length + ' H1 headings found.',
      'Use a single H1 for the main topic and H2/H3 for subtopics.');
  }

  var headings = Array.prototype.slice.call(doc.querySelectorAll('h1, h2, h3, h4, h5, h6'));
  if (headings.length === 0) {
    add('Content', 'Heading structure', 'fail', 3,
      'No headings (H1–H6) found on the page.',
      'Structure content with headings so readers and search engines can scan it.');
  } else {
    var skipped = false;
    var previous = 0;
    headings.forEach(function (heading) {
      var level = Number(heading.tagName.charAt(1));
      if (previous && level > previous + 1) skipped = true;
      previous = level;
    });
    var outline = headings.slice(0, 8).map(function (h) { return h.tagName; }).join(' → ');
    if (skipped) {
      add('Content', 'Heading structure', 'warn', 3,
        headings.length + ' headings, but levels are skipped (' + outline + '…).',
        'Do not skip levels (e.g. H2 straight to H4). Nest headings in order.');
    } else {
      add('Content', 'Heading structure', 'pass', 3,
        headings.length + ' headings in logical order (' + outline + (headings.length > 8 ? '…' : '') + ').',
        'Keep the outline logical as content grows.');
    }
  }

  var bodyCopy = doc.body ? doc.body.cloneNode(true) : null;
  var visibleText = '';
  if (bodyCopy) {
    Array.prototype.forEach.call(
      bodyCopy.querySelectorAll('script, style, noscript, svg, iframe'),
      function (node) { node.remove(); }
    );
    visibleText = bodyCopy.textContent || '';
  }
  var words = countWords(visibleText);
  if (words >= 300) {
    add('Content', 'Content length', 'pass', 3,
      'About ' + words.toLocaleString() + ' words of visible text.',
      'Good depth. Keep content original, useful and updated.');
  } else if (words >= 100) {
    add('Content', 'Content length', 'warn', 3,
      'About ' + words.toLocaleString() + ' words of visible text — fairly thin.',
      'Expand toward 300+ words of genuinely useful content where the page topic allows.');
  } else {
    add('Content', 'Content length', 'fail', 3,
      'Only about ' + words.toLocaleString() + ' words of visible text.',
      'Thin content ranks poorly. Add helpful, original text that fully answers the visitor\'s need.');
  }

  var semanticTags = ['header', 'nav', 'main', 'article', 'section', 'aside', 'footer']
    .filter(function (tag) { return doc.querySelector(tag); });
  if (semanticTags.length >= 3) {
    add('Content', 'Semantic HTML', 'pass', 2,
      'Uses semantic landmarks: ' + semanticTags.join(', ') + '.',
      'Semantic structure helps search engines and assistive technology understand the page.');
  } else if (semanticTags.length >= 1) {
    add('Content', 'Semantic HTML', 'warn', 2,
      'Only uses: ' + semanticTags.join(', ') + '.',
      'Add semantic landmarks such as <header>, <nav>, <main> and <footer> instead of plain <div>s.');
  } else {
    add('Content', 'Semantic HTML', 'fail', 2,
      'No semantic landmarks (header, nav, main, article, footer…) found.',
      'Replace generic <div> wrappers with semantic elements so the page structure is machine-readable.');
  }

  /* ----- Images & Links ----- */

  var images = Array.prototype.slice.call(doc.querySelectorAll('img'));
  if (images.length === 0) {
    add('Images & Links', 'Image alt text', 'warn', 3,
      'No <img> elements found on the page.',
      'Relevant images with descriptive alt text can bring image-search traffic and improve accessibility.');
  } else {
    var withAlt = images.filter(function (img) {
      return (img.getAttribute('alt') || '').trim().length > 0;
    }).length;
    var coverage = Math.round((withAlt / images.length) * 100);
    if (coverage === 100) {
      add('Images & Links', 'Image alt text', 'pass', 3,
        'All ' + images.length + ' image(s) have alt text.',
        'Keep alt text descriptive and natural — avoid keyword stuffing.');
    } else if (coverage >= 80) {
      add('Images & Links', 'Image alt text', 'warn', 3,
        withAlt + ' of ' + images.length + ' images have alt text (' + coverage + '%).',
        'Add descriptive alt text to the remaining ' + (images.length - withAlt) + ' image(s).');
    } else {
      add('Images & Links', 'Image alt text', 'fail', 3,
        'Only ' + withAlt + ' of ' + images.length + ' images have alt text (' + coverage + '%).',
        'Add meaningful alt text to every informative image — it helps image search and screen-reader users.');
    }
  }

  var baseHost = null;
  if (pageUrl) {
    try { baseHost = new URL(pageUrl).hostname; } catch (e) { baseHost = null; }
  }
  var internalLinks = 0;
  var externalLinks = 0;
  var emptyAnchors = 0;
  var totalLinks = 0;

  Array.prototype.forEach.call(doc.querySelectorAll('a[href]'), function (anchor) {
    var href = (anchor.getAttribute('href') || '').trim();
    if (!href || href.charAt(0) === '#' || /^(javascript:|mailto:|tel:|sms:|data:)/i.test(href)) return;
    totalLinks += 1;

    var isAbsolute = /^https?:\/\//i.test(href) || href.indexOf('//') === 0;
    if (!isAbsolute) {
      internalLinks += 1;
    } else {
      try {
        var linkHost = new URL(href.indexOf('//') === 0 ? 'https:' + href : href).hostname;
        if (baseHost && linkHost === baseHost) internalLinks += 1;
        else externalLinks += 1;
      } catch (e) {
        externalLinks += 1;
      }
    }

    var anchorText = (anchor.textContent || '').trim();
    var labelled = anchor.getAttribute('aria-label') || anchor.getAttribute('title');
    var imgAlt = anchor.querySelector('img[alt]');
    var hasImgAlt = imgAlt && (imgAlt.getAttribute('alt') || '').trim().length > 0;
    if (!anchorText && !labelled && !hasImgAlt) emptyAnchors += 1;
  });

  if (internalLinks >= 3) {
    add('Images & Links', 'Internal links', 'pass', 3,
      internalLinks + ' internal link(s) found.',
      'Internal links spread authority and help visitors discover related pages — keep anchor text descriptive.');
  } else if (internalLinks >= 1) {
    add('Images & Links', 'Internal links', 'warn', 3,
      'Only ' + internalLinks + ' internal link(s) found.',
      'Link to related pages on your site with descriptive anchor text.');
  } else {
    add('Images & Links', 'Internal links', 'fail', 3,
      'No internal links found.',
      'Add links to related pages so visitors and search engines can explore your site.');
  }

  if (externalLinks >= 1) {
    add('Images & Links', 'External links', 'pass', 1,
      externalLinks + ' external link(s) found.',
      'Linking to trustworthy sources supports credibility. Review outbound links periodically.');
  } else {
    add('Images & Links', 'External links', 'warn', 1,
      'No external links found.',
      'Where relevant, link to authoritative sources — it signals well-researched content.');
  }

  if (totalLinks === 0) {
    add('Images & Links', 'Link anchor text', 'warn', 2,
      'No usable links found to evaluate.',
      'Add links with clear, descriptive anchor text.');
  } else if (emptyAnchors === 0) {
    add('Images & Links', 'Link anchor text', 'pass', 2,
      'All ' + totalLinks + ' link(s) have descriptive text or labels.',
      'Avoid generic anchors like "click here" — describe the destination.');
  } else if (emptyAnchors <= 2) {
    add('Images & Links', 'Link anchor text', 'warn', 2,
      emptyAnchors + ' link(s) have no anchor text, label or image alt.',
      'Give icon/image links an aria-label or alt text so their purpose is clear.');
  } else {
    add('Images & Links', 'Link anchor text', 'fail', 2,
      emptyAnchors + ' of ' + totalLinks + ' links have no anchor text, label or image alt.',
      'Add descriptive anchor text or aria-labels — empty links confuse users, screen readers and search engines.');
  }

  /* ----- Technical ----- */

  var htmlBytes = typeof TextEncoder !== 'undefined'
    ? new TextEncoder().encode(html).length
    : html.length;
  if (htmlBytes < 100 * 1024) {
    add('Technical', 'HTML size', 'pass', 2,
      'HTML document is ' + formatBytes(htmlBytes) + '.',
      'Lean HTML loads fast. Keep an eye on inline scripts and styles as the page grows.');
  } else if (htmlBytes < 300 * 1024) {
    add('Technical', 'HTML size', 'warn', 2,
      'HTML document is ' + formatBytes(htmlBytes) + ' — on the heavy side.',
      'Move large inline CSS/JS into cached external files and trim unused markup.');
  } else {
    add('Technical', 'HTML size', 'fail', 2,
      'HTML document is ' + formatBytes(htmlBytes) + ' — very large.',
      'Reduce HTML weight: externalize CSS/JS, lazy-load below-the-fold content, and remove unused code.');
  }

  if (fetchTimeMs !== null) {
    var seconds = (fetchTimeMs / 1000).toFixed(2);
    if (fetchTimeMs < 1500) {
      add('Technical', 'Fetch time', 'pass', 2,
        'Page HTML arrived in about ' + seconds + 's.',
        'Fast response. Note this measures HTML download only, not full page rendering.');
    } else if (fetchTimeMs < 3000) {
      add('Technical', 'Fetch time', 'warn', 2,
        'Page HTML took about ' + seconds + 's to arrive.',
        'Check hosting speed, caching and compression (gzip/Brotli) to respond faster.');
    } else {
      add('Technical', 'Fetch time', 'fail', 2,
        'Page HTML took about ' + seconds + 's to arrive — slow.',
        'Slow responses hurt rankings and conversions. Improve hosting, enable caching/compression, and reduce server work.');
    }
  }

  var jsonLdScripts = Array.prototype.slice.call(
    doc.querySelectorAll('script[type="application/ld+json" i]')
  );
  if (jsonLdScripts.length === 0) {
    add('Technical', 'Structured data (JSON-LD)', 'warn', 2,
      'No JSON-LD structured data found.',
      'Add schema.org JSON-LD (e.g. Article, Product, LocalBusiness, FAQ) to qualify for rich results.');
  } else {
    var validCount = 0;
    var types = [];
    jsonLdScripts.forEach(function (script) {
      try {
        var parsed = JSON.parse(script.textContent);
        validCount += 1;
        var items = Array.isArray(parsed) ? parsed : [parsed];
        items.forEach(function (item) {
          if (item && item['@type']) types.push(String(item['@type']));
          if (item && Array.isArray(item['@graph'])) {
            item['@graph'].forEach(function (node) {
              if (node && node['@type']) types.push(String(node['@type']));
            });
          }
        });
      } catch (e) { /* invalid JSON-LD counted below */ }
    });
    if (validCount === jsonLdScripts.length) {
      add('Technical', 'Structured data (JSON-LD)', 'pass', 2,
        validCount + ' valid JSON-LD block(s)' + (types.length ? ' — types: ' + truncateText(types.join(', '), 80) : '') + '.',
        'Validate with Google\'s Rich Results Test and keep data accurate.');
    } else {
      add('Technical', 'Structured data (JSON-LD)', 'fail', 2,
        (jsonLdScripts.length - validCount) + ' of ' + jsonLdScripts.length + ' JSON-LD block(s) contain invalid JSON.',
        'Fix the JSON syntax — invalid structured data is ignored by search engines.');
    }
  }

  /* ----- Social ----- */

  var ogRequired = ['og:title', 'og:description', 'og:image', 'og:url'];
  var ogPresent = ogRequired.filter(function (prop) {
    return metaContent('meta[property="' + prop + '"]');
  });
  if (ogPresent.length === ogRequired.length) {
    add('Social', 'Open Graph tags', 'pass', 2,
      'All core Open Graph tags present (title, description, image, url).',
      'Use a 1200×630px og:image for the best-looking shares on Facebook/WhatsApp/LinkedIn.');
  } else if (ogPresent.length >= 2) {
    var ogMissing = ogRequired.filter(function (p) { return ogPresent.indexOf(p) === -1; });
    add('Social', 'Open Graph tags', 'warn', 2,
      'Missing: ' + ogMissing.join(', ') + '.',
      'Add the missing Open Graph tags so shared links show a rich preview.');
  } else {
    add('Social', 'Open Graph tags', 'fail', 2,
      'Open Graph tags are missing or nearly empty (' + ogPresent.length + ' of 4 core tags).',
      'Add og:title, og:description, og:image and og:url so links shared on social media look professional.');
  }

  var twitterCard = metaContent('meta[name="twitter:card" i]');
  var twitterTitle = metaContent('meta[name="twitter:title" i]');
  if (twitterCard && twitterTitle) {
    add('Social', 'Twitter Card tags', 'pass', 1,
      'Twitter Card type "' + twitterCard + '" with a title tag.',
      'summary_large_image usually performs best for content pages.');
  } else if (twitterCard) {
    add('Social', 'Twitter Card tags', 'warn', 1,
      'twitter:card is set ("' + twitterCard + '") but twitter:title is missing.',
      'Add twitter:title and twitter:description (X falls back to Open Graph, but explicit tags are safer).');
  } else {
    add('Social', 'Twitter Card tags', 'warn', 1,
      'No twitter:card meta tag found.',
      'Add <meta name="twitter:card" content="summary_large_image"> plus title/description for rich X/Twitter previews.');
  }

  var summary = calculateScores(checks);
  return {
    url: pageUrl,
    auditedAt: new Date().toISOString(),
    checks: checks,
    score: summary.score,
    counts: summary.counts,
    categories: summary.categories
  };
}

/* ---------------- Browser UI ---------------- */

function scoreClass(score) {
  if (score >= 75) return 'score-good';
  if (score >= 50) return 'score-mid';
  return 'score-bad';
}

var STATUS_ICONS = {
  pass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v9"/><circle cx="12" cy="18" r="0.5" fill="currentColor"/></svg>',
  fail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12"/></svg>'
};

function initApp() {
  var els = {
    tabUrl: document.getElementById('tab-url'),
    tabPaste: document.getElementById('tab-paste'),
    panelUrl: document.getElementById('panel-url'),
    panelPaste: document.getElementById('panel-paste'),
    urlForm: document.getElementById('url-form'),
    urlInput: document.getElementById('url-input'),
    analyzeBtn: document.getElementById('analyze-btn'),
    pasteForm: document.getElementById('paste-form'),
    htmlInput: document.getElementById('html-input'),
    baseUrlInput: document.getElementById('base-url-input'),
    pasteBtn: document.getElementById('paste-analyze-btn'),
    status: document.getElementById('status'),
    statusText: document.getElementById('status-text'),
    errorBox: document.getElementById('error-box'),
    results: document.getElementById('results'),
    ringValue: document.getElementById('ring-value'),
    scoreNumber: document.getElementById('score-number'),
    resultUrl: document.getElementById('result-url'),
    grade: document.getElementById('grade'),
    gradeNote: document.getElementById('grade-note'),
    countPass: document.getElementById('count-pass'),
    countWarn: document.getElementById('count-warn'),
    countFail: document.getElementById('count-fail'),
    categoryBars: document.getElementById('category-bars'),
    checksContainer: document.getElementById('checks-container'),
    history: document.getElementById('history'),
    historyList: document.getElementById('history-list'),
    historyClear: document.getElementById('history-clear')
  };

  var currentResult = null;
  var currentFilter = 'all';
  var busy = false;

  function switchTab(mode) {
    var urlMode = mode === 'url';
    els.tabUrl.classList.toggle('is-active', urlMode);
    els.tabPaste.classList.toggle('is-active', !urlMode);
    els.tabUrl.setAttribute('aria-selected', String(urlMode));
    els.tabPaste.setAttribute('aria-selected', String(!urlMode));
    els.panelUrl.hidden = !urlMode;
    els.panelPaste.hidden = urlMode;
  }
  els.tabUrl.addEventListener('click', function () { switchTab('url'); });
  els.tabPaste.addEventListener('click', function () { switchTab('paste'); });

  function setStatus(text) {
    if (!text) { els.status.hidden = true; return; }
    els.status.hidden = false;
    els.statusText.textContent = text;
  }

  function setError(html) {
    if (!html) { els.errorBox.hidden = true; els.errorBox.innerHTML = ''; return; }
    els.errorBox.hidden = false;
    els.errorBox.innerHTML = html;
  }

  function setBusy(value) {
    busy = value;
    els.analyzeBtn.disabled = value;
    els.pasteBtn.disabled = value;
  }

  /* ----- History ----- */
  function loadHistory() {
    try {
      var parsed = JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]');
      return Array.isArray(parsed) ? parsed.filter(function (u) { return typeof u === 'string'; }) : [];
    } catch (e) { return []; }
  }

  function renderHistory() {
    var history = loadHistory();
    els.history.hidden = history.length === 0;
    els.historyList.innerHTML = history.map(function (url) {
      return '<button type="button" class="chip history-btn" data-url="' + escapeHtml(url) + '">' +
        escapeHtml(truncateText(url.replace(/^https?:\/\//, ''), 34)) + '</button>';
    }).join(' ');
    Array.prototype.forEach.call(els.historyList.querySelectorAll('.history-btn'), function (btn) {
      btn.addEventListener('click', function () {
        els.urlInput.value = btn.getAttribute('data-url');
        runUrlAudit(btn.getAttribute('data-url'));
      });
    });
  }

  function saveHistory(url) {
    try {
      var history = loadHistory().filter(function (u) { return u !== url; });
      history.unshift(url);
      localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 8)));
    } catch (e) { /* storage unavailable — history is optional */ }
    renderHistory();
  }

  els.historyClear.addEventListener('click', function () {
    try { localStorage.removeItem(HISTORY_KEY); } catch (e) { /* ignore */ }
    renderHistory();
  });

  /* ----- Rendering ----- */
  function renderChecks() {
    if (!currentResult) return;
    var html = '';
    var anyVisible = false;
    CATEGORIES.forEach(function (category) {
      var inCategory = currentResult.checks.filter(function (check) {
        return check.category === category &&
          (currentFilter === 'all' || check.status === currentFilter);
      });
      if (!inCategory.length) return;
      anyVisible = true;
      html += '<h3 class="category-heading">' + escapeHtml(category) + '</h3>';
      html += '<div class="checks-grid">';
      inCategory.forEach(function (check) {
        html += '<article class="check-card status-' + check.status + '">' +
          '<div class="check-head">' +
            '<span class="status-icon">' + STATUS_ICONS[check.status] + '</span>' +
            '<span class="check-title">' + escapeHtml(check.title) + '</span>' +
            '<span class="status-badge">' + escapeHtml(check.status) + '</span>' +
          '</div>' +
          '<p class="check-detail">' + escapeHtml(check.detail) + '</p>' +
          '<p class="check-recommendation"><strong>Recommendation:</strong> ' +
            escapeHtml(check.recommendation) + '</p>' +
        '</article>';
      });
      html += '</div>';
    });
    if (!anyVisible) {
      html = '<p class="no-results">No checks match this filter. ' +
        (currentFilter === 'fail' ? 'Great — there are no issues!' : '') + '</p>';
    }
    els.checksContainer.innerHTML = html;
  }

  function renderResult(result) {
    currentResult = result;
    currentFilter = 'all';
    Array.prototype.forEach.call(document.querySelectorAll('.filter-btn'), function (btn) {
      var active = btn.getAttribute('data-filter') === 'all';
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', String(active));
    });

    var grade = gradeForScore(result.score);
    els.results.hidden = false;
    els.scoreNumber.textContent = String(result.score);
    els.resultUrl.textContent = result.url || 'Pasted HTML';
    els.grade.textContent = grade.grade;
    els.gradeNote.textContent = grade.note;
    els.countPass.textContent = String(result.counts.pass);
    els.countWarn.textContent = String(result.counts.warn);
    els.countFail.textContent = String(result.counts.fail);

    var circumference = 326.7;
    els.ringValue.className.baseVal = 'ring-value ' + scoreClass(result.score);
    els.ringValue.style.strokeDashoffset =
      String(circumference - (result.score / 100) * circumference);

    els.categoryBars.innerHTML = result.categories.map(function (cat) {
      return '<div class="category-bar">' +
        '<div class="category-bar-head"><span>' + escapeHtml(cat.name) + '</span>' +
        '<span class="cat-score">' + cat.score + '/100</span></div>' +
        '<div class="bar-track"><div class="bar-fill ' + scoreClass(cat.score) +
        '" style="width:' + cat.score + '%"></div></div></div>';
    }).join('');

    renderChecks();
    els.results.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  /* ----- Audit runners ----- */
  function runUrlAudit(rawUrl) {
    if (busy) return;
    setError(null);
    var url = normalizeUrl(rawUrl);
    if (!url) {
      setError('Please enter a valid website URL, for example <strong>https://example.com</strong>.');
      els.urlInput.focus();
      return;
    }
    els.urlInput.value = url;
    setBusy(true);
    setStatus('Connecting to the website directly…');

    fetchPageHtml(url, setStatus)
      .then(function (fetched) {
        setStatus('Analyzing page…');
        var result = analyzeHtml(fetched.html, { url: url, fetchTimeMs: fetched.fetchTimeMs });
        setStatus(null);
        setBusy(false);
        saveHistory(url);
        renderResult(result);
      })
      .catch(function () {
        setStatus(null);
        setBusy(false);
        setError(
          '<strong>Could not fetch that page.</strong> The site may block automated or ' +
          'cross-origin requests, or it may be offline. You can still audit it: open ' +
          '<strong>view-source:' + escapeHtml(url) + '</strong> in your browser, copy all the HTML, ' +
          'then switch to the <strong>Paste HTML</strong> tab above and paste it there.'
        );
      });
  }

  els.urlForm.addEventListener('submit', function (event) {
    event.preventDefault();
    runUrlAudit(els.urlInput.value);
  });

  Array.prototype.forEach.call(document.querySelectorAll('.sample-btn'), function (btn) {
    btn.addEventListener('click', function () {
      switchTab('url');
      els.urlInput.value = btn.getAttribute('data-url');
      runUrlAudit(btn.getAttribute('data-url'));
    });
  });

  els.pasteForm.addEventListener('submit', function (event) {
    event.preventDefault();
    if (busy) return;
    setError(null);
    var html = els.htmlInput.value || '';
    if (html.trim().length < 20 || html.indexOf('<') === -1) {
      setError('Please paste the page\'s HTML source first (it should start with something like <strong>&lt;!DOCTYPE html&gt;</strong>).');
      els.htmlInput.focus();
      return;
    }
    var baseUrl = null;
    if (els.baseUrlInput.value.trim()) {
      baseUrl = normalizeUrl(els.baseUrlInput.value);
      if (!baseUrl) {
        setError('The optional page URL does not look valid. Fix it or leave it empty.');
        els.baseUrlInput.focus();
        return;
      }
    }
    setBusy(true);
    setStatus('Analyzing pasted HTML…');
    setTimeout(function () {
      try {
        var result = analyzeHtml(html, { url: baseUrl, fetchTimeMs: null });
        setStatus(null);
        setBusy(false);
        renderResult(result);
      } catch (error) {
        setStatus(null);
        setBusy(false);
        setError('Something went wrong while analyzing that HTML. Please check the pasted source and try again.');
      }
    }, 30);
  });

  /* ----- Result actions ----- */
  Array.prototype.forEach.call(document.querySelectorAll('.filter-btn'), function (btn) {
    btn.addEventListener('click', function () {
      currentFilter = btn.getAttribute('data-filter');
      Array.prototype.forEach.call(document.querySelectorAll('.filter-btn'), function (other) {
        var active = other === btn;
        other.classList.toggle('is-active', active);
        other.setAttribute('aria-pressed', String(active));
      });
      renderChecks();
    });
  });

  document.getElementById('copy-btn').addEventListener('click', function () {
    if (!currentResult) return;
    var text = buildReportText(currentResult);
    var done = function () { setStatus('Report copied to clipboard.'); };
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
    } else {
      fallbackCopy(text);
      done();
    }
    setTimeout(function () { setStatus(null); }, 2500);
  });

  function fallbackCopy(text) {
    var area = document.createElement('textarea');
    area.value = text;
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    try { document.execCommand('copy'); } catch (e) { /* clipboard unavailable */ }
    area.remove();
  }

  document.getElementById('download-btn').addEventListener('click', function () {
    if (!currentResult) return;
    var host = 'pasted-html';
    if (currentResult.url) {
      try { host = new URL(currentResult.url).hostname; } catch (e) { /* keep default */ }
    }
    var date = currentResult.auditedAt.slice(0, 10);
    var blob = new Blob([buildReportText(currentResult)], { type: 'text/plain;charset=utf-8' });
    var link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = 'seo-audit-' + host + '-' + date + '.txt';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(link.href); }, 1000);
  });

  document.getElementById('print-btn').addEventListener('click', function () {
    window.print();
  });

  document.getElementById('new-audit-btn').addEventListener('click', function () {
    els.results.hidden = true;
    currentResult = null;
    setError(null);
    setStatus(null);
    switchTab('url');
    els.urlInput.value = '';
    document.getElementById('audit').scrollIntoView({ behavior: 'smooth' });
    els.urlInput.focus();
  });

  renderHistory();
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    CATEGORIES: CATEGORIES,
    normalizeUrl: normalizeUrl,
    escapeHtml: escapeHtml,
    truncateText: truncateText,
    countWords: countWords,
    formatBytes: formatBytes,
    gradeForScore: gradeForScore,
    calculateScores: calculateScores,
    buildReportText: buildReportText
  };
}
