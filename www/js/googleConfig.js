(function (root) {
  // Configure your Google Cloud OAuth 2.0 Client ID here (or set it inside the app's Google Account tab)
  // Create a free OAuth Client ID at https://console.cloud.google.com/apis/credentials
  root.GOGU_GOOGLE_CONFIG = {
    clientId: '',
    appName: 'Gogu',
    companyName: 'CLI games',
    packageName: 'com.cligames.gogu',
    scopes: 'openid email profile https://www.googleapis.com/auth/drive.appdata',
  };
})(window);
