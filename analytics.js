// Google Analytics for the main site (Tag Manager container GTM-PNF84HJ9), with a
// cookie consent banner.
//
// Nothing from Google is loaded and no cookie is set until the visitor clicks
// "Accept". The choice is remembered in localStorage and can be changed at any
// time with llrCookieSettings() (the "Cookie settings" link in the footer).
// Google consent mode is set as well, ads storage stays denied in every case.
(function () {
   // Google tag of the main site: a Tag Manager container (GTM-...) is loaded
   // with gtm.js, a plain Google tag (G-... / GT-...) with gtag/js + config
   const TAG_ID = "GTM-PNF84HJ9";
   const SUBJECT = "pages"; // "...see which <SUBJECT> are read" in the banner
   // shared with the main site (same origin), so one choice covers both
   const STORAGE_KEY = "llr-analytics-consent"; // "granted" | "denied"

   window.dataLayer = window.dataLayer || [];
   window.gtag = function () { dataLayer.push(arguments); };
   gtag("consent", "default", {
      analytics_storage: "denied",
      ad_storage: "denied",
      ad_user_data: "denied",
      ad_personalization: "denied",
   });

   function getChoice() {
      try { return localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
   }

   function setChoice(choice) {
      try { localStorage.setItem(STORAGE_KEY, choice); } catch (e) { /* private mode: ask again next time */ }
   }

   let loaded = false;
   function loadAnalytics() {
      gtag("consent", "update", { analytics_storage: "granted" });
      if (loaded) return;
      loaded = true;
      // TAG_ID may list several IDs ("G-...,GTM-..."): every Google tag is
      // configured through one gtag.js, every Tag Manager container loads its
      // gtm.js; they all share dataLayer and the consent state above.
      const ids = TAG_ID.split(",").map((id) => id.trim()).filter(Boolean);
      const googleTags = ids.filter((id) => !id.startsWith("GTM-"));
      const containers = ids.filter((id) => id.startsWith("GTM-"));
      const loadScript = (src) => {
         const script = document.createElement("script");
         script.async = true;
         script.src = src;
         document.head.appendChild(script);
      };
      gtag("js", new Date());
      googleTags.forEach((id) => gtag("config", id)); // containers configure their own tags
      if (googleTags.length) loadScript("https://www.googletagmanager.com/gtag/js?id=" + googleTags[0]);
      containers.forEach((id) => loadScript("https://www.googletagmanager.com/gtm.js?id=" + id));
   }

   // Consent withdrawn: stop tracking and remove the Google Analytics cookies
   // (set on the current host or on a parent domain).
   function removeAnalytics() {
      gtag("consent", "update", { analytics_storage: "denied" });
      const parts = location.hostname.split(".");
      const domains = [""];
      for (let i = 0; i < parts.length - 1; i++) domains.push("; domain=." + parts.slice(i).join("."));
      document.cookie.split(";").forEach((cookie) => {
         const name = cookie.split("=")[0].trim();
         if (name === "_ga" || name.startsWith("_ga_") || name === "_gid" || name.startsWith("_gat")) {
            domains.forEach((domain) => {
               document.cookie = name + "=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/" + domain;
            });
         }
      });
   }

   function hideBanner() {
      const banner = document.getElementById("cookie-banner");
      if (banner) banner.remove();
   }

   // The banner brings its own styles, so it never depends on a (possibly
   // cached, older) style.css.
   const STYLE = `
      .card.cookie-banner {
         position: fixed; left: 50%; bottom: 12px; transform: translateX(-50%);
         width: min(760px, calc(100% - 24px)); margin: 0; padding: 8px 10px 8px 14px; z-index: 1000;
         display: flex; align-items: center; gap: 12px;
         background-color: #2c2d30; border-left: 4px solid #26A69A; color: #fff;
         font-size: 13px; line-height: 1.4;
      }
      .cookie-banner .cookie-text { flex: 1; margin: 0; }
      .cookie-banner .cookie-actions { display: flex; flex-shrink: 0; gap: 4px; }
      .cookie-banner .btn, .cookie-banner .btn-flat { height: 30px; line-height: 30px; padding: 0 12px; font-size: 13px; }
      .cookie-banner .btn, .cookie-banner .btn:hover, .cookie-banner .btn:focus { background-color: #26A69A; }
      .cookie-banner .btn-flat { color: #fff; }
      @media only screen and (max-width: 600px) {
         .card.cookie-banner { flex-direction: column; align-items: stretch; gap: 6px; }
         .cookie-banner .cookie-actions { justify-content: flex-end; }
      }`;

   function showBanner() {
      hideBanner();
      if (!document.getElementById("cookie-banner-style")) {
         const style = document.createElement("style");
         style.id = "cookie-banner-style";
         style.textContent = STYLE;
         document.head.appendChild(style);
      }
      const banner = document.createElement("div");
      banner.id = "cookie-banner";
      banner.className = "card cookie-banner";
      banner.setAttribute("role", "dialog");
      banner.setAttribute("aria-label", "Cookie consent");
      banner.setAttribute("data-nosnippet", ""); // keep it out of Google's result snippets
      banner.innerHTML = `
         <p class="cookie-text"><b>Cookies:</b> I use Google Analytics to count visits and see which ${SUBJECT} are read.
         It only loads if you accept, and you can change your mind any time
         with the "Cookie settings" link at the bottom of the page.</p>
         <div class="cookie-actions">
            <button type="button" class="btn-flat cookie-decline" data-choice="denied">Decline</button>
            <button type="button" class="btn cookie-accept" data-choice="granted">Accept</button>
         </div>`;
      banner.addEventListener("click", (event) => {
         const choice = event.target.closest("[data-choice]")?.dataset.choice;
         if (!choice) return;
         setChoice(choice);
         if (choice === "granted") loadAnalytics();
         else removeAnalytics();
         hideBanner();
      });
      document.body.appendChild(banner);
   }

   window.llrCookieSettings = function () {
      if (document.body) showBanner();
   };

   const choice = getChoice();
   if (choice === "granted") {
      loadAnalytics();
   } else if (choice !== "denied") {
      if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", showBanner);
      else showBanner();
   }
})();
