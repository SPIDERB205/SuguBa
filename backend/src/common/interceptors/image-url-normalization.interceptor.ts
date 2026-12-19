import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

const IMAGE_URL_FIELDS = new Set(['photoUrl', 'logoUrl', 'bannerUrl']);

function normalizeImageUrl(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  const markdownLink = trimmed.match(/^\[(.*?)\]\((https?:\/\/.*?)\)$/i);
  return markdownLink ? markdownLink[2] : trimmed;
}

function normalizeImagePayload(value: unknown, parentKey = ''): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => normalizeImagePayload(item, parentKey));
  }
  if (!value || typeof value !== 'object' || value instanceof Date || Buffer.isBuffer(value)) {
    return value;
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return value;

  const entries = Object.entries(value as Record<string, unknown>);
  return Object.fromEntries(entries.map(([key, child]) => {
    if (IMAGE_URL_FIELDS.has(key)) {
      return [key, normalizeImageUrl(child)];
    }
    if (key === 'bannerUrls' && Array.isArray(child)) {
      return [key, child.map(normalizeImageUrl)];
    }
    if (key === 'url' && parentKey === 'images') {
      return [key, normalizeImageUrl(child)];
    }
    return [key, normalizeImagePayload(child, key)];
  }));
}

@Injectable()
export class ImageUrlNormalizationInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((data) => normalizeImagePayload(data)));
  }
}
