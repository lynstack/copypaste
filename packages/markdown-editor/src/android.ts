/** Whether the browser runs on Android, where the keyboard types all text as a composition. */
export const onAndroid = () => /Android\b/.test(navigator.userAgent);
