import { Paginated } from '@sawaari/shared';

/**
 * The shape every repository in this codebase shares.
 *
 * A repository is the ONLY thing that knows whether a row came out of a JSON
 * fixture or a Postgres table. Services and controllers depend on these
 * interfaces through a DI token and never import a concrete implementation.
 */
export interface IDataSource<TEntity, TId = string> {
  findById(id: TId): Promise<TEntity | null>;
  findAll(): Promise<TEntity[]>;
}

export interface IPaginatedDataSource<TEntity, TQuery> {
  findMany(query: TQuery): Promise<Paginated<TEntity>>;
}

/** Implemented by anything holding a connection that must be closed on shutdown. */
export interface IDisposableDataSource {
  dispose(): Promise<void>;
}
