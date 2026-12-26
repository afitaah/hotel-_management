/**
 * Central HotelHub product branding.
 * Import from here instead of hardcoding the product name in pages.
 *
 * Platform branding = HotelHub (this file).
 * Tenant/hotel branding = names and logos from workspace context / future settings.
 * Do not let tenant settings overwrite these platform values.
 */
export const branding = {
  name: "HotelHub",
  productName: "HotelHub – Hotel Management System",
  description: "Central Platform for Hotel Management",
  slogan: "One Platform. Complete Hotel Management.",
  shortName: "HotelHub",
  tagline: "HOTEL MANAGEMENT",
  poweredBy: "Powered by HotelHub",
  sidebarCredit(country) {
    return country === "SO" ? "Powered by Abaal Software" : branding.poweredBy;
  },
  documentTitle: "HotelHub | Hotel Management",
  businessModel: "Multi-Tenant SaaS Platform",
  logo: "/branding/hotelhub-logo.png",
  logoDark: "/branding/hotelhub-logo-dark.png",
  icon: "/branding/hotelhub-icon.png",
  favicon: "/branding/favicon.png",
};

export default branding;
