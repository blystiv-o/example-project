import { redactRequestInputs, type RequestInput } from './request-inputs';

export interface ErrorLocation {
  column?: number;
  file: string;
  function?: string;
  line?: number;
}

export interface ErrorDetails {
  application_location?: ErrorLocation;
  location?: ErrorLocation;
  message: string;
  name: string;
  stack?: string;
}

const STACK_FRAME_PATTERN = /^\s*at\s+(?:(.*?)\s+\()?(.+?):(\d+):(\d+)\)?$/;
const FIRST_STACK_FRAME = /\n\s+at\s/;

/**
 * Describes an error for the log. Values the client sent with the request (`inputs`) are replaced
 * with `<input:source>` in the message and in the message part of the stack, so the logged text
 * keeps the shape of the defect without the user's data.
 */
export function errorDetails(error: unknown, inputs: readonly RequestInput[] = []): ErrorDetails {
  if (!(error instanceof Error)) {
    return { name: 'UnknownError', message: redactRequestInputs(String(error), inputs) };
  }

  const frames = stackFrames(error.stack);
  const applicationLocation = frames.find((frame) => isApplicationFrame(frame.file));
  return {
    name: error.name,
    message: redactRequestInputs(error.message, inputs),
    ...(error.stack ? { stack: redactStackMessage(error.stack, inputs) } : {}),
    ...(frames[0] ? { location: frames[0] } : {}),
    ...(applicationLocation ? { application_location: applicationLocation } : {}),
  };
}

/** Frames are file paths from code; only the message that heads the stack can hold request data. */
function redactStackMessage(stack: string, inputs: readonly RequestInput[]): string {
  const framesAt = stack.search(FIRST_STACK_FRAME);
  if (framesAt < 0) return redactRequestInputs(stack, inputs);
  return redactRequestInputs(stack.slice(0, framesAt), inputs) + stack.slice(framesAt);
}

function stackFrames(stack?: string): ErrorLocation[] {
  if (!stack) return [];
  const frames: ErrorLocation[] = [];
  for (const line of stack.split('\n').slice(1)) {
    const match = STACK_FRAME_PATTERN.exec(line);
    if (!match?.[2]) continue;
    frames.push({
      ...(match[1] ? { function: match[1].replace(/^async\s+/, '') } : {}),
      file: match[2],
      line: Number(match[3]),
      column: Number(match[4]),
    });
  }
  return frames;
}

function isApplicationFrame(file: string): boolean {
  return /\/apps\/api\/(?:src|dist)\//.test(file) && !file.includes('/node_modules/');
}
