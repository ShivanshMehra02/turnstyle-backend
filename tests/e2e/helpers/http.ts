/*
 * Thin HTTP client wrapper around undici. Two reasons we don't use
 * fetch directly: (1) we want a consistent error shape so test
 * assertions are readable, and (2) we want to inject the bearer
 * token automatically.
 */

import { request } from 'undici';

export interface HttpOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  headers?: Record<string, string>;
  bearer?: string;
}

export interface HttpResponse<T = unknown> {
  status: number;
  body: T;
  headers: Record<string, string | string[]>;
}

export async function http<T = unknown>(
  url: string,
  opts: HttpOptions = {},
): Promise<HttpResponse<T>> {
  const headers: Record<string, string> = {
    'content-type': 'application/json',
    ...(opts.headers ?? {}),
  };
  if (opts.bearer) headers['authorization'] = `Bearer ${opts.bearer}`;

  const res = await request(url, {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });

  const text = await res.body.text();
  let parsed: T;
  try {
    parsed = text ? (JSON.parse(text) as T) : (undefined as T);
  } catch {
    parsed = text as unknown as T;
  }
  return {
    status: res.statusCode,
    body: parsed,
    headers: res.headers as Record<string, string | string[]>,
  };
}

/**
 * Like http() but throws if the response is not in the 2xx range.
 * Useful for "set up the test" calls where any failure is fatal.
 */
export async function httpOk<T = unknown>(
  url: string,
  opts: HttpOptions = {},
): Promise<T> {
  const res = await http<T>(url, opts);
  if (res.status < 200 || res.status >= 300) {
    throw new Error(
      `HTTP ${res.status} ${opts.method ?? 'GET'} ${url}: ${JSON.stringify(res.body)}`,
    );
  }
  return res.body;
}
