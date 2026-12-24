export interface AccountDashboardData {
  user: {
    id: string;
    email: string;
    username: string | null;
    previousUsername: string | null;
    name: string | null;
    hasPassword: boolean;
    emailVerifiedAt: string | null;
    role: string;
    passwordUpdatedAt: string | null;
    createdAt: string;
  };
  profile: {
    displayName: string | null;
    avatarUrl: string | null;
    bio: string;
    location: string;
    websiteUrl: string;
    portfolioUrl: string;
    githubUrl: string;
    linkedinUrl: string;
    otherSocialUrl: string;
    developerRole: string;
    experienceLevel: string;
    languages: string[];
    frameworks: string[];
    technologies: string[];
    skills: string[];
    favouriteLanguage: string;
    preferredEnv: string;
    intro: string;
    visibility: "public" | "private" | "unlisted";
    showEmail: boolean;
    showActivity: boolean;
    showProjects: boolean;
    onboardingCompleted: boolean;
  } | null;
  preferences: {
    theme: "light" | "dark" | "system" | "high-contrast";
    fontFamily: string;
    fontSize: number;
    fontWeight: "400" | "500" | "600";
    lineHeight: number;
    tabSize: number;
    wordWrap: boolean;
    minimap: boolean;
    lineNumbers: boolean;
    bracketPairColorization: boolean;
    autoSave: boolean;
    formatOnSave: boolean;
    autoClosingBrackets: boolean;
    autoClosingQuotes: boolean;
    intellisense: boolean;
    defaultWorkspace: string;
    defaultLanguage: string;
    defaultTemplate: string;
    defaultShell: "jsh" | "local";
    editorLayout: "standard" | "zen" | "compact";
    sidebarPosition: "left" | "right";
    panelPosition: "bottom" | "right";
    terminalVisible: boolean;
    previewVisible: boolean;
    defaultAiProvider: "ollama" | "webllm" | "gemini" | "demo";
    defaultAiModel: string;
    aiEnabled: boolean;
    aiResponseStyle: "concise" | "detailed" | "pedagogical";
    codeExplanation: boolean;
    autoDebugging: boolean;
    codeCompletion: boolean;
    saveChatHistory: boolean;
    contextAware: boolean;
    notifySecurityAlerts: boolean;
    notifyLoginAlerts: boolean;
    notifyProductUpdates: boolean;
  } | null;
  security: {
    twoFactorEnabled: boolean;
    emailOtpEnabled: boolean;
    unusedRecoveryCodesCount: number;
    passkeys: Array<{
      id: string;
      deviceName: string;
      backedUp: boolean;
      lastUsedAt: string | null;
      createdAt: string;
    }>;
    connectedAccounts: Array<{
      id: string;
      provider: string;
      email: string | null;
      displayName: string | null;
      avatarUrl: string | null;
      createdAt: string;
    }>;
    availableOAuthProviders: Array<{
      id: string;
      name: string;
      configured: boolean;
    }>;
    emailDeliveryConfigured: boolean;
  };
  subscription: {
    plan: string;
    status: string;
    billingInterval: string;
    currentPeriodEnd: string | null;
  };
  stats: {
    totalProjects: number;
    totalFiles: number;
    totalCodingSessions: number;
    totalLinesOfCode: number;
    totalAiInteractions: number;
    mostUsedLanguages: Array<{ language: string; files: number }>;
    lastActiveAt: string | null;
    accountCreatedAt: string;
  };
}
