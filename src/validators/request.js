import { HttpError } from "../utils/http-error.js";

export function optionalReadingSettings(value) {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, "readingSettings must be an object.");
  }
  const result = {};
  for (const key of ["autoDiscover", "trackPov", "trackTimeline"]) {
    if (value[key] !== undefined) {
      if (typeof value[key] !== "boolean") throw new HttpError(400, `${key} must be a boolean.`);
      result[key] = value[key];
    }
  }
  if (value.voiceLanguage !== undefined) {
    if (!["en-US", "fr-FR"].includes(value.voiceLanguage)) throw new HttpError(400, "Unsupported dictation language.");
    result.voiceLanguage = value.voiceLanguage;
  }
  return result;
}

export function optionalNoteContext(body) {
  const result = {};
  for (const key of ["pov", "timeline"]) {
    if (body[key] === undefined) continue;
    if (typeof body[key] !== "string" || body[key].trim().length > 120) {
      throw new HttpError(400, `${key} must be a string of at most 120 characters.`);
    }
    result[key] = body[key].trim();
  }
  return result;
}

export function requireString(value, fieldName, options = {}) {
  const trimmed = typeof value === "string" ? value.trim() : "";

  if (!trimmed) {
    throw new HttpError(400, `${fieldName} is required.`);
  }

  if (options.minLength && trimmed.length < options.minLength) {
    throw new HttpError(400, `${fieldName} must be at least ${options.minLength} characters.`);
  }

  return trimmed;
}

export function optionalString(value) {
  return typeof value === "string" ? value.trim() : "";
}

export function optionalPositiveInteger(value, fieldName) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number.parseInt(String(value), 10);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new HttpError(400, `${fieldName} must be a positive integer.`);
  }

  return parsed;
}

export function optionalStringArray(value, fieldName) {
  if (value === undefined || value === null) {
    return [];
  }

  if (!Array.isArray(value)) {
    throw new HttpError(400, `${fieldName} must be an array of strings.`);
  }

  return value
    .map((entry) => (typeof entry === "string" ? entry.trim() : ""))
    .filter(Boolean);
}

export function optionalNoteReference(value, fieldName) {
  if (value === undefined || value === null) {
    return undefined;
  }

  if (typeof value !== "object" || Array.isArray(value)) {
    throw new HttpError(400, `${fieldName} must be an object.`);
  }

  const mode = value.mode === "page" || value.mode === "chapter" ? value.mode : null;

  if (!mode) {
    throw new HttpError(400, `${fieldName}.mode must be "page" or "chapter".`);
  }

  const start = requirePositiveInteger(value.start, `${fieldName}.start`);
  const rawEnd = value.end;

  if (rawEnd === undefined || rawEnd === null || rawEnd === "") {
    return {
      mode,
      start,
    };
  }

  const end = requirePositiveInteger(rawEnd, `${fieldName}.end`);

  if (end < start) {
    throw new HttpError(400, `${fieldName}.end must be greater than or equal to ${fieldName}.start.`);
  }

  return {
    mode,
    start,
    ...(end > start ? { end } : {}),
  };
}

export function requirePositiveInteger(value, fieldName) {
  const parsed = Number.parseInt(String(value), 10);

  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new HttpError(400, `${fieldName} must be a positive integer.`);
  }

  return parsed;
}

export function requireRating(value) {
  const parsed = Number.parseInt(String(value), 10);

  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5) {
    throw new HttpError(400, "rating must be an integer between 1 and 5.");
  }

  return parsed;
}
