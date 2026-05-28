declare module 'sql.js' {
  export interface Database {
    run(sql: string, params?: unknown[]): void;
    exec(sql: string): Array<{ columns: string[]; values: unknown[][] }>;
    export(): Uint8Array;
  }

  export interface SqlJsStatic {
    Database: new (data?: Uint8Array) => Database;
  }

  export interface SqlJsInitConfig {
    locateFile?: (file: string) => string;
  }

  export default function initSqlJs(config?: SqlJsInitConfig): Promise<SqlJsStatic>;
}
