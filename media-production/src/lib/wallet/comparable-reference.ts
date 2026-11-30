// AI-authored (Claude Code), feature 009.
import { normalizeDigits } from '@/lib/i18n/normalize-digits';

/** As the database compares references, near enough. A miss only means "unknown". */
export const comparableReference = (reference: string) =>
  normalizeDigits(reference)
    .replace(/[​-‏‪-‮⁠-⁩﻿]/g, '')
    .trim()
    .toLowerCase();
