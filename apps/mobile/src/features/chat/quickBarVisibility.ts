/**
 * Quick check-in chip bar is hidden only when the message composer TextInput
 * is focused AND the software keyboard is currently visible.
 */
export function shouldHideQuickCheckIns(
  composerFocused: boolean,
  keyboardVisible: boolean,
): boolean {
  return Boolean(composerFocused && keyboardVisible);
}
