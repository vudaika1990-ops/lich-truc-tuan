export type SoundAlertType = 'chime' | 'warning' | 'urgent';

export function playAlertSound(_type: SoundAlertType = 'chime'): void {
  // Lightweight no-op or Web Audio beep can be added if needed
}
