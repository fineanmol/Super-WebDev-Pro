// Technology signatures for the Tech Stack detector.
//
// Each entry: { name, category, icon, checks: [...] }. Check types:
//   { script: /re/ }        a <script src> URL matches (capture group 1 = version)
//   { link: /re/ }          a <link href> URL matches (capture group 1 = version)
//   { meta: /re/ }          <meta name="generator"> matches (group 1 = version)
//   { dom: "selector", attr?: "name" }   a strict DOM marker exists; attr gives the version
//   { global: "a.b", version?: "a.c" }   a page JS global exists (read through
//                                         the background MAIN-world probe)
//   { cssVar: "--tw-" }     a same-origin stylesheet declares custom properties with this prefix
//   { global: "@react" }   structural runtime probes (see readPageGlobals in
//                          background.js): "@react", "@vue", "@webpack"
//   implies: ["Name"]       a detection also reports the technology it is built on
// HTTP response headers are not available to content scripts.
//
// Signals must be strong: no loose class-name substrings.

const V = "(\\d+(?:\\.\\d+){1,2})";
const re = (s) => new RegExp(s, "i");

export const SIGNATURES = [
  // JavaScript frameworks
  { name: "React", category: "JavaScript framework", icon: "⚛️", checks: [
    { dom: "[data-reactroot], [data-reactid]" },
    { script: re(`react(?:-dom)?@${V}`) },
    { script: /\/react(?:-dom)?(?:\.production|\.development)?(?:\.min)?\.js(?:$|\?)/i },
    { global: "React.version", version: "React.version" },
    { global: "__REACT_DEVTOOLS_GLOBAL_HOOK__.renderers.size" },
    { global: "@react" },
  ] },
  { name: "Next.js", category: "Web framework", icon: "▲", checks: [
    { dom: "script#__NEXT_DATA__" }, { dom: "#__next" },
    { script: /\/_next\/static\//i },
    { global: "__NEXT_DATA__.buildId" }, { global: "next.version", version: "next.version" },
  ], implies: ["React"] },
  { name: "Nuxt", category: "Web framework", icon: "💚", checks: [
    { dom: "#__nuxt" }, { script: /\/_nuxt\//i }, { global: "__NUXT__" }, { global: "$nuxt" },
  ], implies: ["Vue.js"] },
  { name: "Vue.js", category: "JavaScript framework", icon: "💚", checks: [
    { dom: "[data-v-app]" }, { dom: "[v-cloak]" },
    { script: re(`vue@${V}`) },
    { script: /\/vue(?:\.global|\.runtime)?(?:\.esm-browser)?(?:\.prod)?(?:\.min)?\.js(?:$|\?)/i },
    { global: "Vue.version", version: "Vue.version" }, { global: "__VUE__" },
    { global: "@vue", version: "@vue" },
  ] },
  { name: "VitePress", category: "Static site generator", icon: "⚡", checks: [
    { meta: re(`VitePress v?(\\d+(?:\\.\\d+){1,2}(?:-[\\w.]+)?)`) }, { global: "__VITEPRESS__" }, { global: "__VP_SITE_DATA__" },
  ], implies: ["Vue.js", "Vite"] },
  { name: "VuePress", category: "Static site generator", icon: "📗", checks: [
    { meta: re(`VuePress ?v?${V}?`) }, { global: "__VUEPRESS__" },
  ], implies: ["Vue.js"] },
  { name: "Vite", category: "Build tool", icon: "⚡", checks: [
    { script: /\/@vite\/client(?:$|\?)/i }, { global: "__vite_plugin_react_preamble_installed__" },
  ] },
  { name: "webpack", category: "Build tool", icon: "📦", checks: [
    { global: "@webpack" },
  ] },
  { name: "Lit", category: "JavaScript library", icon: "🔥", checks: [
    { global: "litElementVersions.0", version: "litElementVersions.0" },
    { global: "litHtmlVersions.0", version: "litHtmlVersions.0" },
    { global: "reactiveElementVersions.0" },
    { script: re(`lit(?:-element|-html)?@${V}`) },
  ] },
  { name: "Turbo", category: "JavaScript framework", icon: "🚄", checks: [
    { global: "Turbo.session" }, { dom: "turbo-frame" }, { script: re(`@hotwired/turbo@${V}`) },
  ] },
  { name: "React Router", category: "JavaScript library", icon: "🧭", checks: [
    { global: "__reactRouterVersion", version: "__reactRouterVersion" }, { global: "__reactRouterContext" },
  ], implies: ["React"] },
  { name: "TanStack Query", category: "JavaScript library", icon: "🔄", checks: [
    { global: "__TANSTACK_QUERY_CLIENT__" },
  ] },
  { name: "styled-components", category: "JavaScript library", icon: "💅", checks: [
    { dom: "style[data-styled], style[data-styled-version]", attr: "data-styled-version" },
  ] },
  { name: "Emotion", category: "JavaScript library", icon: "👩‍🎤", checks: [
    { dom: "style[data-emotion]" },
  ] },
  { name: "Angular", category: "JavaScript framework", icon: "🅰️", checks: [
    { dom: "[ng-version]", attr: "ng-version" }, { global: "ng.getComponent" },
  ] },
  { name: "AngularJS", category: "JavaScript framework", icon: "🅰️", checks: [
    { dom: "[ng-app], [data-ng-app]" }, { script: re(`angular(?:js)?[/@.-]${V}`) }, { global: "angular.version.full", version: "angular.version.full" },
  ] },
  { name: "Svelte", category: "JavaScript framework", icon: "🔥", checks: [
    { dom: "[data-svelte-h]" }, { dom: "[class*='svelte-']", classRe: /^svelte-[a-z0-9]{5,}$/ }, { global: "__svelte" },
  ] },
  { name: "SvelteKit", category: "Web framework", icon: "🔥", checks: [
    { dom: "[data-sveltekit-preload-data], [data-sveltekit-reload]" }, { script: /\/_app\/immutable\//i },
  ], implies: ["Svelte"] },
  { name: "Astro", category: "Web framework", icon: "🚀", checks: [
    { dom: "astro-island" }, { meta: re(`Astro v?${V}`) },
  ] },
  { name: "Gatsby", category: "Static site generator", icon: "💜", checks: [
    { dom: "#___gatsby" }, { meta: re(`Gatsby ${V}`) }, { global: "___gatsby" },
  ], implies: ["React"] },
  { name: "Remix", category: "Web framework", icon: "💿", checks: [
    { global: "__remixContext" }, { global: "__remixManifest" },
  ], implies: ["React"] },
  { name: "Ember.js", category: "JavaScript framework", icon: "🐹", checks: [
    { dom: ".ember-application" }, { global: "Ember.VERSION", version: "Ember.VERSION" },
  ] },
  { name: "Preact", category: "JavaScript framework", icon: "⚛️", checks: [
    { script: re(`preact@${V}`) }, { global: "preact.version", version: "preact.version" },
  ] },
  { name: "Alpine.js", category: "JavaScript framework", icon: "⛰️", checks: [
    { dom: "[x-data]" }, { script: re(`alpinejs@${V}`) }, { global: "Alpine.version", version: "Alpine.version" },
  ] },
  { name: "htmx", category: "JavaScript library", icon: "🔁", checks: [
    { dom: "[hx-get], [hx-post], [data-hx-get], [data-hx-post]" }, { script: re(`htmx\\.org@${V}`) }, { global: "htmx.version", version: "htmx.version" },
  ] },
  { name: "Stimulus", category: "JavaScript framework", icon: "🎛️", checks: [
    { dom: "[data-controller]" }, { global: "Stimulus" },
  ], minSignals: 2 },

  // Libraries
  { name: "jQuery", category: "JavaScript library", icon: "💲", checks: [
    { script: re(`jquery[.@/-]?${V}(?:\\.slim)?(?:\\.min)?\\.js`) },
    { script: /\/jquery(?:\.slim)?(?:\.min)?\.js(?:$|\?)/i },
    { script: /code\.jquery\.com|ajax\.googleapis\.com\/ajax\/libs\/jquery/i },
    { global: "jQuery.fn.jquery", version: "jQuery.fn.jquery" },
  ] },
  { name: "jQuery UI", category: "JavaScript library", icon: "💲", checks: [
    { script: re(`jquery-ui[.@/-]?${V}`) }, { script: /jquery-ui(?:\.min)?\.js/i }, { global: "jQuery.ui.version", version: "jQuery.ui.version" },
  ] },
  { name: "Lodash", category: "JavaScript library", icon: "🧰", checks: [
    { script: re(`lodash(?:\\.js)?@${V}`) }, { script: /\/lodash(?:\.min)?\.js/i }, { global: "_.VERSION", version: "_.VERSION" },
  ] },
  { name: "Underscore.js", category: "JavaScript library", icon: "🧰", checks: [
    { script: re(`underscore@${V}`) }, { script: /\/underscore(?:-min)?\.js/i },
  ] },
  { name: "Moment.js", category: "JavaScript library", icon: "⏱️", checks: [
    { script: re(`moment(?:\\.js)?@${V}`) }, { script: /\/moment(?:\.min)?\.js/i }, { global: "moment.version", version: "moment.version" },
  ] },
  { name: "GSAP", category: "Animation", icon: "🌀", checks: [
    { script: re(`gsap@${V}`) }, { script: /\/gsap(?:\.min)?\.js|\/TweenMax/i }, { global: "gsap.version", version: "gsap.version" },
  ] },
  { name: "Three.js", category: "3D graphics", icon: "🧊", checks: [
    { script: re(`three@0?\\.?${V}`) }, { script: /\/three(?:\.module)?(?:\.min)?\.js/i }, { global: "THREE.REVISION", version: "THREE.REVISION" },
  ] },
  { name: "D3", category: "Data visualisation", icon: "📈", checks: [
    { script: re(`d3@${V}`) }, { script: /\/d3(?:\.v\d)?(?:\.min)?\.js/i }, { global: "d3.version", version: "d3.version" },
  ] },
  { name: "Chart.js", category: "Data visualisation", icon: "📊", checks: [
    { script: re(`chart\\.js@${V}`) }, { script: /\/chart(?:\.umd)?(?:\.min)?\.js/i }, { global: "Chart.version", version: "Chart.version" },
  ] },
  { name: "Swiper", category: "UI library", icon: "🎠", checks: [
    { script: re(`swiper@${V}`) }, { link: /swiper(?:-bundle)?(?:\.min)?\.css/i }, { dom: ".swiper-wrapper" },
  ], minSignals: 1 },
  { name: "core-js", category: "JavaScript library", icon: "🧩", checks: [
    { global: "__core-js_shared__" },
  ] },

  // UI frameworks / CSS
  { name: "Bootstrap", category: "UI framework", icon: "🅱️", checks: [
    { link: re(`bootstrap@${V}`) }, { script: re(`bootstrap@${V}`) },
    { link: /\/bootstrap(?:\.bundle)?(?:\.min)?\.css(?:$|\?)/i }, { script: /\/bootstrap(?:\.bundle)?(?:\.min)?\.js(?:$|\?)/i },
    { cssVar: "--bs-" }, { global: "bootstrap.Tooltip.VERSION", version: "bootstrap.Tooltip.VERSION" },
  ] },
  { name: "Tailwind CSS", category: "UI framework", icon: "🎨", checks: [
    { cssVar: "--tw-" }, { script: /cdn\.tailwindcss\.com/i }, { link: re(`tailwindcss@${V}`) },
  ] },
  { name: "Bulma", category: "UI framework", icon: "🟩", checks: [
    { link: re(`bulma@${V}`) }, { link: /\/bulma(?:\.min)?\.css/i }, { cssVar: "--bulma-" },
  ] },
  { name: "Foundation", category: "UI framework", icon: "🧱", checks: [
    { link: re(`foundation-sites@${V}`) }, { link: /\/foundation(?:\.min)?\.css/i }, { global: "Foundation.version", version: "Foundation.version" },
  ] },
  { name: "Material UI", category: "UI framework", icon: "🧷", checks: [
    { dom: "[class^='MuiBox-'], [class*=' MuiButton-'], [class^='MuiButton-']" },
  ] },
  { name: "Font Awesome", category: "Font scripts", icon: "🏳️", checks: [
    { link: re(`font-?awesome(?:@|/)${V}`) }, { link: /font-?awesome/i }, { script: /kit\.fontawesome\.com|fontawesome/i },
  ] },
  { name: "Google Fonts", category: "Font scripts", icon: "🔤", checks: [
    { link: /fonts\.googleapis\.com/i }, { link: /fonts\.gstatic\.com/i },
  ] },
  { name: "Adobe Fonts", category: "Font scripts", icon: "🔤", checks: [
    { link: /use\.typekit\.net/i }, { script: /use\.typekit\.net/i },
  ] },

  // CMS / platforms
  { name: "WordPress", category: "CMS", icon: "📝", checks: [
    { meta: re(`WordPress ?${V}?`) }, { link: /\/wp-content\/|\/wp-includes\//i }, { script: /\/wp-content\/|\/wp-includes\//i },
    { dom: "link[rel='https://api.w.org/']" },
  ] },
  { name: "WooCommerce", category: "Ecommerce", icon: "🛒", checks: [
    { script: /\/wp-content\/plugins\/woocommerce\//i }, { meta: re(`WooCommerce ${V}`) }, { dom: ".woocommerce" },
  ], minSignals: 1, implies: ["WordPress"] },
  { name: "Shopify", category: "Ecommerce", icon: "🛍️", checks: [
    { script: /cdn\.shopify\.com/i }, { meta: /shopify/i }, { global: "Shopify.shop" },
  ] },
  { name: "Magento", category: "Ecommerce", icon: "🛒", checks: [
    { script: /\/static\/version\d+\/frontend\//i }, { dom: "script[type='text/x-magento-init']" },
  ] },
  { name: "BigCommerce", category: "Ecommerce", icon: "🛒", checks: [
    { script: /cdn\d*\.bigcommerce\.com/i }, { global: "BCData" },
  ] },
  { name: "Wix", category: "Website builder", icon: "🧩", checks: [
    { meta: /wix\.com/i }, { script: /static\.parastorage\.com/i },
  ] },
  { name: "Squarespace", category: "Website builder", icon: "⬛", checks: [
    { meta: /squarespace/i }, { script: /static1?\.squarespace\.com/i }, { global: "Static.SQUARESPACE_CONTEXT" },
  ] },
  { name: "Webflow", category: "Website builder", icon: "🌊", checks: [
    { meta: /webflow/i }, { dom: "html[data-wf-site]" }, { global: "Webflow" },
  ] },
  { name: "Framer", category: "Website builder", icon: "🖼️", checks: [
    { meta: /framer/i }, { script: /framerusercontent\.com|framer\.com\/m\//i },
  ] },
  { name: "Drupal", category: "CMS", icon: "💧", checks: [
    { meta: re(`Drupal ?${V}?`) }, { script: /\/sites\/(?:all|default)\/|\/core\/misc\/drupal\.js/i }, { global: "Drupal.behaviors" },
  ] },
  { name: "Joomla", category: "CMS", icon: "🧩", checks: [
    { meta: /joomla/i }, { script: /\/media\/jui\/|\/media\/system\/js\//i },
  ] },
  { name: "Ghost", category: "CMS", icon: "👻", checks: [
    { meta: re(`Ghost ?${V}?`) },
  ] },
  { name: "Hugo", category: "Static site generator", icon: "📦", checks: [
    { meta: re(`Hugo ?${V}?`) },
  ] },
  { name: "Jekyll", category: "Static site generator", icon: "🧪", checks: [
    { meta: re(`Jekyll ?v?${V}?`) },
  ] },
  { name: "Docusaurus", category: "Static site generator", icon: "🦖", checks: [
    { meta: re(`Docusaurus ?v?${V}?`) }, { global: "docusaurus" },
  ], implies: ["React"] },
  { name: "HubSpot", category: "Marketing automation", icon: "🧲", checks: [
    { script: /js\.hs-scripts\.com|js\.hsforms\.net|js\.hs-analytics\.net/i }, { global: "_hsq" },
  ] },

  // Analytics and tag managers
  { name: "Google Analytics", category: "Analytics", icon: "📊", checks: [
    { script: /googletagmanager\.com\/gtag\/js|google-analytics\.com\/(?:analytics|ga)\.js/i }, { global: "gtag" }, { global: "ga" },
  ] },
  { name: "Google Tag Manager", category: "Tag manager", icon: "🏷️", checks: [
    { script: /googletagmanager\.com\/gtm\.js/i }, { global: "google_tag_manager" },
  ] },
  { name: "Segment", category: "Customer data platform", icon: "🧮", checks: [
    { script: /cdn\.segment\.com/i }, { global: "analytics.VERSION", version: "analytics.VERSION" },
  ] },
  { name: "Hotjar", category: "Analytics", icon: "🔥", checks: [
    { script: /static\.hotjar\.com/i }, { global: "hj" },
  ] },
  { name: "Mixpanel", category: "Analytics", icon: "📈", checks: [
    { script: /cdn\.mxpnl\.com|mixpanel/i }, { global: "mixpanel.__loaded" },
  ] },
  { name: "Plausible", category: "Analytics", icon: "📈", checks: [
    { script: /plausible\.io\/js/i }, { global: "plausible" },
  ] },
  { name: "Matomo", category: "Analytics", icon: "📈", checks: [
    { script: /matomo\.js|piwik\.js/i }, { global: "Matomo" }, { global: "_paq" },
  ] },
  { name: "Microsoft Clarity", category: "Analytics", icon: "📈", checks: [
    { script: /clarity\.ms\/tag/i }, { global: "clarity" },
  ] },
  { name: "Meta Pixel", category: "Advertising", icon: "📣", checks: [
    { script: /connect\.facebook\.net\/[^/]+\/fbevents\.js/i }, { global: "fbq" },
  ] },
  { name: "Fathom", category: "Analytics", icon: "📈", checks: [
    { script: /cdn\.usefathom\.com/i }, { global: "fathom" },
  ] },
  { name: "Cloudflare Web Analytics", category: "Analytics", icon: "☁️", checks: [
    { script: /static\.cloudflareinsights\.com/i },
  ] },

  // Hosting / CDN hints
  { name: "Cloudflare", category: "CDN", icon: "☁️", checks: [
    { script: /\/cdn-cgi\//i }, { link: /\/cdn-cgi\//i },
  ] },
  { name: "Vercel", category: "Hosting", icon: "▲", checks: [
    { script: /\/_vercel\/insights|vercel-insights\.com|\/_vercel\/speed-insights/i },
  ] },
  { name: "Netlify", category: "Hosting", icon: "🟢", checks: [
    { script: /netlify-identity-widget|\/\.netlify\//i },
  ] },
  { name: "cdnjs", category: "CDN", icon: "🌐", checks: [{ script: /cdnjs\.cloudflare\.com/i }, { link: /cdnjs\.cloudflare\.com/i }] },
  { name: "jsDelivr", category: "CDN", icon: "🌐", checks: [{ script: /cdn\.jsdelivr\.net/i }, { link: /cdn\.jsdelivr\.net/i }] },
  { name: "unpkg", category: "CDN", icon: "🌐", checks: [{ script: /unpkg\.com/i }, { link: /unpkg\.com/i }] },

  // Payments, support, security, monitoring
  { name: "Stripe", category: "Payments", icon: "💳", checks: [{ script: /js\.stripe\.com/i }, { global: "Stripe.version", version: "Stripe.version" }] },
  { name: "PayPal", category: "Payments", icon: "💳", checks: [{ script: /paypal\.com\/sdk\/js|paypalobjects\.com/i }, { global: "paypal.version", version: "paypal.version" }] },
  { name: "Intercom", category: "Live chat", icon: "💬", checks: [{ script: /widget\.intercom\.io|js\.intercomcdn\.com/i }, { global: "Intercom" }] },
  { name: "Zendesk", category: "Live chat", icon: "💬", checks: [{ script: /static\.zdassets\.com|zopim/i }, { global: "zE" }] },
  { name: "Drift", category: "Live chat", icon: "💬", checks: [{ script: /js\.driftt\.com/i }, { global: "drift" }] },
  { name: "Crisp", category: "Live chat", icon: "💬", checks: [{ script: /client\.crisp\.chat/i }, { global: "$crisp" }] },
  { name: "reCAPTCHA", category: "Security", icon: "🛡️", checks: [{ script: /google\.com\/recaptcha|gstatic\.com\/recaptcha|recaptcha\.net/i }, { global: "grecaptcha" }] },
  { name: "hCaptcha", category: "Security", icon: "🛡️", checks: [{ script: /hcaptcha\.com\/1\/api\.js/i }, { global: "hcaptcha" }] },
  { name: "Cloudflare Turnstile", category: "Security", icon: "🛡️", checks: [{ script: /challenges\.cloudflare\.com\/turnstile/i }, { global: "turnstile" }] },
  { name: "Sentry", category: "Error monitoring", icon: "🚨", checks: [{ script: /browser\.sentry-cdn\.com|js\.sentry-cdn\.com/i }, { global: "Sentry.SDK_VERSION", version: "Sentry.SDK_VERSION" }, { global: "__SENTRY__" }] },
  { name: "Bugsnag", category: "Error monitoring", icon: "🐞", checks: [{ script: /d2wy8f7a9ursnm\.cloudfront\.net|bugsnag/i }, { global: "Bugsnag" }] },
  { name: "OneTrust", category: "Cookie compliance", icon: "🍪", checks: [{ script: /cdn\.cookielaw\.org|optanon/i }, { global: "OneTrust" }] },
  { name: "Cookiebot", category: "Cookie compliance", icon: "🍪", checks: [{ script: /consent\.cookiebot\.com/i }, { global: "Cookiebot" }] },
  { name: "YouTube embed", category: "Video", icon: "▶️", checks: [{ dom: "iframe[src*='youtube.com/embed'], iframe[src*='youtube-nocookie.com/embed']" }] },
  { name: "Vimeo embed", category: "Video", icon: "▶️", checks: [{ dom: "iframe[src*='player.vimeo.com']" }] },
];

// Every global path any signature asks about (for the MAIN-world probe).
export function globalPaths() {
  const out = new Set();
  for (const s of SIGNATURES) for (const c of s.checks) {
    if (c.global) out.add(c.global);
    if (c.version) out.add(c.version);
  }
  return Array.from(out);
}
