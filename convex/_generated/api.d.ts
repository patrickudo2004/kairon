/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as auth from "../auth.js";
import type * as authQueries from "../authQueries.js";
import type * as chat from "../chat.js";
import type * as desktopAuth from "../desktopAuth.js";
import type * as eventLogs from "../eventLogs.js";
import type * as feedback from "../feedback.js";
import type * as http from "../http.js";
import type * as members from "../members.js";
import type * as orgs from "../orgs.js";
import type * as profiles from "../profiles.js";
import type * as programs from "../programs.js";
import type * as stageMessages from "../stageMessages.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  auth: typeof auth;
  authQueries: typeof authQueries;
  chat: typeof chat;
  desktopAuth: typeof desktopAuth;
  eventLogs: typeof eventLogs;
  feedback: typeof feedback;
  http: typeof http;
  members: typeof members;
  orgs: typeof orgs;
  profiles: typeof profiles;
  programs: typeof programs;
  stageMessages: typeof stageMessages;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {};
