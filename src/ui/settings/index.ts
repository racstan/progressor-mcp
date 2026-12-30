// Every section of the Settings page, in the order shown. A feature adds its section in
// src/ui/settings/<Feature>.tsx and one line here (with its group, groups.ts); Settings.tsx shows it with "Reset this section",
// and "Reset all settings to defaults" resets it too.
import { advancedSection, finishedSection, popUpsSection, themeSection, tourSection } from "./Look.js";
import { motionSection } from "./Motion.js";
import { appsSection } from "./Apps.js";
import { phoneSection } from "./Phone.js";
import { networkSection } from "./Network.js";
import { installSection } from "./Install.js";
import { estimatesSection } from "./Estimates.js";
import { evidenceSection } from "./Evidence.js";
import { dependenciesSection } from "./Dependencies.js";
import { checkupSection } from "./Checkup.js";
import { historySection } from "./History.js";
import { releaseSection } from "./Release.js";
import { handoffsSection } from "./Handoffs.js";
import { alternativesSection } from "./Alternatives.js";
import { routinesSection } from "./Routines.js";
import { memorySection, serversSection } from "./Memory.js";
import { portSection } from "./Port.js";
import { backgroundSection } from "./Background.js";
import { claimsSection } from "./Claims.js";
import { handTestsSection } from "./HandTests.js";
import { featuresSection } from "./Features.js";
import { insightsSection } from "./Insights.js";
import { webhooksSection } from "./Webhooks.js";
import { archiveSection } from "./Archive.js";
import { costSection } from "./Cost.js";
import { githubSection } from "./Github.js";
import { syncSection } from "./Sync.js";
import { sharingSection } from "./Sharing.js";
import { anyFolderSection, checksSection, folderSetupSection, homePageSection, updatesSection } from "./Home.js";
import type { SettingsSection } from "./types.js";

export type { SettingsContext, SettingsSection, Theme } from "./types.js";

export const SETTINGS_SECTIONS: SettingsSection[] = [
  themeSection,
  motionSection,
  popUpsSection,
  homePageSection,
  finishedSection,
  tourSection,
  featuresSection,
  appsSection,
  insightsSection,
  // Features' sections go here, one line each.
  phoneSection,
  webhooksSection,
  updatesSection,
  networkSection,
  installSection,
  estimatesSection,
  evidenceSection,
  dependenciesSection,
  checkupSection,
  historySection,
  releaseSection,
  handoffsSection,
  routinesSection,
  alternativesSection,
  claimsSection,
  handTestsSection,
  archiveSection,
  costSection,
  checksSection,
  githubSection,
  anyFolderSection,
  syncSection,
  sharingSection,
  memorySection,
  serversSection,
  portSection,
  backgroundSection,
  folderSetupSection,
  advancedSection,
];
