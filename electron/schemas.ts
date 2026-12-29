import { z } from 'zod'

const credential = z.string().trim().min(1).max(120)
const questionText = z.string().trim().min(3).max(200)
const answerText = z.string().trim().min(1).max(200)

export const setupSchema = z.object({
  username: credential,
  displayName: credential,
  password: z.string().min(6).max(256),
  securityQ1: questionText.optional(),
  securityA1: answerText.optional(),
  securityQ2: questionText.optional(),
  securityA2: answerText.optional(),
})
export const loginSchema = z.object({ username: credential, password: z.string().min(1).max(256) })
export const recoverSchema = z.object({ username: credential, recoveryKey: z.string().min(8).max(64), newPassword: z.string().min(6).max(256) })
export const setSecurityQuestionsSchema = z.object({
  q1: questionText,
  a1: answerText,
  q2: questionText,
  a2: answerText,
})
export const recoverByQuestionsSchema = z.object({
  username: credential,
  answer1: answerText,
  answer2: answerText,
  newPassword: z.string().min(6).max(256),
})
export const saveRecoveryKeySchema = z.object({
  username: credential,
  recoveryKey: z.string().trim().min(8).max(64),
})
