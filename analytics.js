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
      const isContainer = TAG_ID.startsWith("GTM-");
      gtag("js", new Date());
      if (!isContainer) gtag("config", TAG_ID); // a container configures its own tags
      const script = document.createElement("script");
      script.async = true;
      script.src = "https://www.googletagmanager.com/" + (isContainer ? "gtm.js" : "gtag/js") + "?id=" + TAG_ID;
      document.head.appendChild(script);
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

   function showBanner() {
      hideBanner();
      const banner = document.createElement("div");
      banner.id = "cookie-banner";
      banner.className = "card cookie-banner";
      banner.setAttribute("role", "dialog");
      banner.setAttribute("aria-label", "Cookie consent");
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
