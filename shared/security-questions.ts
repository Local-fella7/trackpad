export const SECURITY_QUESTIONS = [
  'What city was your business founded in?',
  "What is your mother's first name?",
  'What was the name of your first school?',
  'What is your favorite childhood nickname?',
  'What street did you grow up on?',
  'What was the name of your first pet?',
] as const

export function normalizeSecurityAnswer(answer: string): string {
  return String(answer ?? '')
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, ' ')
}
