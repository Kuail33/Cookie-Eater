// ============= SCORING FUNCTIONS ===============
// Give scores to a page element if they contain similiarties to TOS/ Cookies

// Condition 1: Keywords in text content (+3 each, Max +12)
function scoreKeywords(el: Element): number {
  const text = ((el as HTMLElement).innerText || '').toLowerCase();
  const keywords = ['cookie', 'consent', 'privacy', 'accept all', 'agree', 'terms'];
  let score = 0;
  for (const kw of keywords) {
    if (text.includes(kw)) score += 3;
  }
  return Math.min(score, 12);
}

// Condition 2: Has accept/reject buttons (Max +10)
function scoreButtons(el: Element): number {
  const buttons = el.querySelectorAll('button, a[role="button"], [class*="btn"]'); // anything that looks like a btn
  const buttonKeywords = ['accept', 'agree', 'reject', 'decline', 'manage', 'preferences', 'settings', 'nessecary'];
  
  for (const btn of buttons) {
    const btnText = (btn.textContent || '').toLowerCase().trim();
        for (const kw of buttonKeywords) {
      if (btnText.includes(kw))  return 10; 
    }
  }
  return 0;
}

// Condition 3: Check if the pos of an element is floating above the page like overlays and banners typically do
function scorePositioning(el: Element): number {
  let score = 0;
  const style = getComputedStyle(el);

  const position = style.position;
  if (position === 'fixed' || position === 'sticky') score += 5;

  const zIndex = parseInt(style.zIndex, 10);
  if (!isNaN(zIndex) && zIndex > 999) score += 5;

  return score;
}

// Condition 4: Known Consent Management Platform selectors (+15)
const KNOWN_CMP_SELECTORS = [
  '#onetrust-consent-sdk',
  '#onetrust-banner-sdk',
  '.cc-window',                    // CookieConsent
  '#cookiebanner',
  '#cookie-notice',
  '#gdpr-consent',
  '#CybotCookiebotDialog',        // Cookiebot
  '[class*="cookie-banner"]',
  '[class*="consent-banner"]',
  '[id*="cookie-consent"]',
  '[aria-label*="cookie" i]',
  '[aria-label*="consent" i]',
];

function scoreKnownCMP(el: Element): number {
  for (const selector of KNOWN_CMP_SELECTORS) {
    try {
      if (el.matches(selector) || el.querySelector(selector)) return 15;
    } catch {
      // invalid selector => skip 
    }
  }
  return 0;
}

// Condition 5: Check if element contains links to privacy/terms pages (+5)
function scorePolicyLinks(el: Element): number {
  const links = el.querySelectorAll('a[href]');
  const policyPatterns = ['/privacy', '/terms', '/cookie', '/legal', '/gdpr', '/data-policy'];

  for (const link of links) {
    const href = (link.getAttribute('href') || '').toLowerCase();
    for (const pattern of policyPatterns) {
      if (href.includes(pattern)) return 5;
    }
  }
  return 0;
}

// Condition 6: Check if element cover significant part of viewport area (+3)
function scoreSize(el: Element): number {
  const rect = el.getBoundingClientRect();
  const viewportArea = window.innerWidth * window.innerHeight;
  const elArea = rect.width * rect.height;

  // Element covers at least 5% of the viewport
  if (viewportArea > 0 && elArea / viewportArea >= 0.05) return 3;
  return 0;
}


// ============= COMBINED SCORE ===============
const SCORE_THRESHOLD = 15;

function scoreElement(el: Element): number {
  return (
    scoreKeywords(el) +
    scoreButtons(el) +
    scorePositioning(el) +
    scoreKnownCMP(el) +
    scorePolicyLinks(el) +
    scoreSize(el)
  );
}

// ============= TEXT EXTRACTION ===============
function extractCleanText(el: Element): string {
  const clone = el.cloneNode(true) as Element;

  // Remove noise elements
  const junk = clone.querySelectorAll('script, style, noscript, iframe, svg, img');
  junk.forEach(j => j.remove());

  // innerText respects visibility and preserves line breaks
  const text = (clone as HTMLElement).innerText || clone.textContent || '';
  return text.replace(/\n{3,}/g, '\n\n').trim();
}

// ============= DETECTION ENGINE ===============
let detected = false; // only notify once per page

function handleDetected(el: Element): void {
  if (detected) return;
  detected = true;

  const text = extractCleanText(el);
  if (text.length < 20) return; // too short to be meaningful

  chrome.runtime.sendMessage({
    type: 'TOS_DETECTED',
    text: text,
    url: window.location.href,
  });
}

function scanDOM(root: Element | Document): void {
  if (detected) return;

  // // Check if the added node itself is the TOS element (not just a wrapper around it)
  if (root instanceof Element) {
    if (scoreElement(root) >= SCORE_THRESHOLD) {
      handleDetected(root);
      return;
    }
  }

  // Check if the added node is only a wrapper of TOS element
  const candidates = (root as Element).querySelectorAll?.(
    'div, section, aside, dialog, [role="dialog"], [role="banner"], [role="alertdialog"], form'
  );
  if (!candidates) return; // return if this node's inner elements does not exist

  for (const el of candidates) {
    if (scoreElement(el) >= SCORE_THRESHOLD) {
      handleDetected(el);
      return;
    }
  }
}

// --- Initial scan (catches potential TOS already in the DOM) ---
scanDOM(document);

// --- MutationObserver (catches banners injected after page load) ---
const observer = new MutationObserver((mutations) => {
  if (detected) {
    observer.disconnect();
    return;
  }

  for (const mutation of mutations) {
    for (const node of mutation.addedNodes) {
      if (node instanceof Element) {
        scanDOM(node);
        if (detected) {
          observer.disconnect();
          return;
        }
      }
    }
  }
});

observer.observe(document.body, { childList: true, subtree: true });

// --- Auto-disconnect after 30 seconds to avoid performance drain ---
setTimeout(() => observer.disconnect(), 30_000);