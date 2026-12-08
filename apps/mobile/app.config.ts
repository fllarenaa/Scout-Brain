import type { ConfigContext, ExpoConfig } from "expo/config";

/**
 * Scout Brain mobile app config.
 * Change the bundle identifiers below to ones you own before publishing to the stores.
 */
const IOS_BUNDLE_ID = process.env.SCOUT_IOS_BUNDLE_ID ?? "com.scoutbrain.app";
const ANDROID_PACKAGE = process.env.SCOUT_ANDROID_PACKAGE ?? "com.scoutbrain.app";

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Scout Brain",
  slug: "scout-brain",
  version: "0.1.0",
  orientation: "default",
  icon: "./assets/icon.png",
  scheme: "scoutbrain",
  userInterfaceStyle: "automatic",
  backgroundColor: "#F5F6F8",
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: true,
    buildNumber: "1",
    infoPlist: {
      // Lets the app reach a self-hosted server on your local network over http (e.g. http://192.168.0.10:4000).
      NSAppTransportSecurity: { NSAllowsLocalNetworking: true },
      NSLocalNetworkUsageDescription: "Scout Brain connects to your Scout Brain server on your local network.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    versionCode: 1,
    adaptiveIcon: { foregroundImage: "./assets/adaptive-icon.png", backgroundColor: "#4352E8" },
    permissions: ["android.permission.RECORD_AUDIO", "android.permission.CAMERA", "android.permission.POST_NOTIFICATIONS", "android.permission.SCHEDULE_EXACT_ALARM"],
  },
  plugins: [
    "expo-router",
    "expo-sqlite",
    "expo-secure-store",
    ["expo-splash-screen", { image: "./assets/splash.png", imageWidth: 140, backgroundColor: "#F5F6F8", dark: { backgroundColor: "#0B0D12" } }],
    ["expo-audio", { microphonePermission: "Scout Brain uses the microphone to record voice notes and dictate questions." }],
    ["expo-image-picker", { cameraPermission: "Scout Brain uses the camera to scan documents into your notes.", photosPermission: "Scout Brain lets you import photos of documents." }],
    ["expo-notifications", { icon: "./assets/notification-icon.png", color: "#4352E8" }],
    [
      "expo-share-intent",
      {
        iosActivationRules: {
          NSExtensionActivationSupportsText: true,
          NSExtensionActivationSupportsWebURLWithMaxCount: 1,
          NSExtensionActivationSupportsImageWithMaxCount: 5,
          NSExtensionActivationSupportsFileWithMaxCount: 5,
        },
        androidIntentFilters: ["text/*", "image/*", "application/pdf", "audio/*"],
        androidMultiIntentFilters: ["image/*", "application/pdf"],
        disableExperimental: true,
      },
    ],
    [
      "expo-build-properties",
      {
        // Allows http:// to a self-hosted server on your LAN. Use https in production.
        android: { usesCleartextTraffic: true },
      },
    ],
  ],
  experiments: { typedRoutes: false },
  extra: {
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? "",
    eas: { projectId: process.env.EAS_PROJECT_ID },
  },
});
