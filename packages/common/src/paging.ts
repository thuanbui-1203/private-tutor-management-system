import { z } from 'zod';

/** List endpoints page by `page` (from 1) and `pageSize` (docs/08 P8). */
export const PAGE_SIZE_DEFAULT = 20;
export const PAGE_SIZE_MAX = 50;

/** Query fields of a paged list; add them to the endpoint's own query schema. */
export const pageQuery = {
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(PAGE_SIZE_MAX).default(PAGE_SIZE_DEFAULT),
};

/** One page of a list, with how many match in all (every filter applied before paging). */
export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Rows to skip for this page. */
export const pageOffset = (q: { page: number; pageSize: number }) => (q.page - 1) * q.pageSize;
