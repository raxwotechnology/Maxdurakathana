"use client";

import useSettingsStore from "@/store/settingsStore";

export default function BrandName() {
  return useSettingsStore((s) => s.settings?.shopName) || "Mobixa";
}
