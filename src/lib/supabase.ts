/**
 * Cliente de base de datos para el navegador que enruta todas las consultas
 * a través de `/api/db` (autenticado con cookie HttpOnly `pipe_session` y RBAC en servidor).
 * Así las tablas en Supabase pueden permanecer 100% cerradas (RLS sin acceso público `anon`).
 */

type DbAction = 'select' | 'insert' | 'update' | 'delete';
type FilterOp = 'eq' | 'neq' | 'in' | 'gte' | 'lte' | 'lt' | 'gt' | 'not' | 'ilike';

interface DbFilter {
  op: FilterOp;
  column: string;
  value?: any;
  notOp?: string;
}

interface DbOrder {
  column: string;
  ascending?: boolean;
}

export interface DbError {
  message: string;
  code?: string;
  details?: string;
  hint?: string;
}

export interface DbResponse<T = any> {
  data: T;
  error: DbError | null;
  count?: number | null;
}

class DbQueryBuilder implements PromiseLike<DbResponse> {
  private table: string;
  private action: DbAction = 'select';
  private selectCols?: string;
  private selectOptions?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean };
  private payloadData?: any;
  private filters: DbFilter[] = [];
  private orders: DbOrder[] = [];
  private limitCount?: number;
  private isSingle = false;
  private isMaybeSingle = false;
  private execPromise?: Promise<DbResponse>;

  constructor(table: string) {
    this.table = table;
  }

  select(
    columns: string = '*',
    options?: { count?: 'exact' | 'planned' | 'estimated'; head?: boolean }
  ): this {
    // Si ya se llamó insert/update/delete, .select() indica devolver filas afectadas
    this.selectCols = columns;
    if (options) this.selectOptions = options;
    return this;
  }

  insert(payload: any): this {
    this.action = 'insert';
    this.payloadData = payload;
    return this;
  }

  update(payload: any): this {
    this.action = 'update';
    this.payloadData = payload;
    return this;
  }

  delete(): this {
    this.action = 'delete';
    return this;
  }

  eq(column: string, value: any): this {
    this.filters.push({ op: 'eq', column, value });
    return this;
  }

  neq(column: string, value: any): this {
    this.filters.push({ op: 'neq', column, value });
    return this;
  }

  in(column: string, values: any[]): this {
    this.filters.push({ op: 'in', column, value: values });
    return this;
  }

  gte(column: string, value: any): this {
    this.filters.push({ op: 'gte', column, value });
    return this;
  }

  lte(column: string, value: any): this {
    this.filters.push({ op: 'lte', column, value });
    return this;
  }

  lt(column: string, value: any): this {
    this.filters.push({ op: 'lt', column, value });
    return this;
  }

  gt(column: string, value: any): this {
    this.filters.push({ op: 'gt', column, value });
    return this;
  }

  ilike(column: string, pattern: string): this {
    this.filters.push({ op: 'ilike', column, value: pattern });
    return this;
  }

  not(column: string, operator: string, value: any): this {
    this.filters.push({ op: 'not', column, notOp: operator, value });
    return this;
  }

  order(column: string, options?: { ascending?: boolean }): this {
    this.orders.push({ column, ascending: options?.ascending ?? true });
    return this;
  }

  limit(count: number): this {
    this.limitCount = count;
    return this;
  }

  single(): this {
    this.isSingle = true;
    return this;
  }

  maybeSingle(): this {
    this.isMaybeSingle = true;
    return this;
  }

  private execute(): Promise<DbResponse> {
    if (!this.execPromise) {
      this.execPromise = (async () => {
        try {
          const res = await fetch('/api/db', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            cache: 'no-store',
            body: JSON.stringify({
              table: this.table,
              action: this.action,
              select: this.selectCols,
              selectOptions: this.selectOptions,
              payload: this.payloadData,
              filters: this.filters,
              orders: this.orders,
              limit: this.limitCount,
              single: this.isSingle,
              maybeSingle: this.isMaybeSingle,
            }),
          });

          const json = await res.json();
          if (!res.ok) {
            return {
              data: null,
              error: json?.error || {
                message: `Error de servidor (${res.status})`,
                code: String(res.status),
              },
              count: null,
            };
          }

          return {
            data: json.data ?? null,
            error: json.error ?? null,
            count: json.count ?? null,
          };
        } catch (err: any) {
          return {
            data: null,
            error: {
              message: err?.message || 'Failed to fetch',
            },
            count: null,
          };
        }
      })();
    }
    return this.execPromise;
  }

  then<TResult1 = DbResponse, TResult2 = never>(
    onfulfilled?: ((value: DbResponse) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: any) => TResult2 | PromiseLike<TResult2>) | null
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected);
  }
}

export const supabase = {
  from(table: string): DbQueryBuilder {
    return new DbQueryBuilder(table);
  },
};
