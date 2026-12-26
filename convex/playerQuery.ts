/**
 * Player list reads for HTTP routes.
 *
 * LANDMINE: a Convex query gets 1 second of execution time. Reading every
 * era, or returning a whole era of full documents, in one query exceeds or
 * nearly exceeds it, so those requests are read in pages and combined here.
 */
import type { ActionCtx } from "./_generated/server";
import type { Doc } from "./_generated/dataModel";
import { api, internal } from "./_generated/api";
import { filterPlayers } from "./playerFilters";
import type { FilterResult, PlayerFilterArgs, TeamType } from "./playerFilters";

const ERAS: TeamType[] = ["curr", "class", "allt"];

/** Largest result a single-era request returns through one query. */
const SINGLE_QUERY_LIMIT = 100;

/** Same result as players.getAllFiltered, for any size of request. */
export async function runPlayerQuery(
  ctx: Pick<ActionCtx, "runQuery">,
  args: PlayerFilterArgs
): Promise<FilterResult<Doc<"players">>> {
  const limit = args.limit || 50;
  const offset = args.offset || 0;
  const oneTeam = args.teams?.length === 1;
  const smallSingleEra = args.teamType !== undefined && limit <= SINGLE_QUERY_LIMIT;
  if (oneTeam || smallSingleEra) {
    return await ctx.runQuery(api.players.getAllFiltered, args);
  }

  const eras = args.teamType ? [args.teamType] : ERAS;
  const perEra = await Promise.all(
    eras.map(async (teamType) => {
      const matches: Doc<"players">[] = [];
      let total = 0;
      let cursor: string | null = null;
      for (;;) {
        const page: FilteredPage = await ctx.runQuery(internal.players.getFilteredPage, {
          ...args,
          teamType,
          limit: offset + limit,
          cursor,
        });
        matches.push(...page.players);
        total += page.totalCount;
        if (page.isDone) return { matches, total };
        cursor = page.continueCursor;
      }
    })
  );

  const totalCount = perEra.reduce((sum, era) => sum + era.total, 0);
  // Ties sort by creation time, the order a single table read yields.
  const matches = perEra
    .flatMap((era) => era.matches)
    .sort((a, b) => a._creationTime - b._creationTime);
  const { players } = filterPlayers(matches, args);
  return { players, totalCount, hasMore: offset + limit < totalCount };
}

type ArchiveFilterArgs = Pick<
  PlayerFilterArgs,
  "teamType" | "teams" | "positions" | "minOverall" | "maxOverall" | "search" | "limit" | "offset"
>;

/**
 * Same result as rosterArchive.getVersionPlayers, for any size of request.
 * Archived rows are smaller than live ones, so an era fits in one query.
 */
export async function runVersionPlayerQuery(
  ctx: Pick<ActionCtx, "runQuery">,
  { gameVersion, ...args }: ArchiveFilterArgs & { gameVersion: string }
): Promise<FilterResult<Doc<"rosterArchive">>> {
  const limit = args.limit ?? 50;
  const offset = args.offset ?? 0;
  if (args.teamType !== undefined || limit <= SINGLE_QUERY_LIMIT) {
    return await ctx.runQuery(api.rosterArchive.getVersionPlayers, { gameVersion, ...args });
  }
  const perEra: FilterResult<Doc<"rosterArchive">>[] = await Promise.all(
    ERAS.map((teamType) =>
      ctx.runQuery(api.rosterArchive.getVersionPlayers, {
        gameVersion,
        ...args,
        teamType,
        limit: offset + limit,
        offset: 0,
      })
    )
  );
  const totalCount = perEra.reduce((sum, era) => sum + era.totalCount, 0);
  const players = perEra
    .flatMap((era) => era.players)
    .sort(
      (a, b) =>
        b.overall - a.overall ||
        a.name.localeCompare(b.name) ||
        a._creationTime - b._creationTime
    )
    .slice(offset, offset + limit);
  return { players, totalCount, hasMore: offset + limit < totalCount };
}

type FilteredPage = {
  players: Doc<"players">[];
  totalCount: number;
  isDone: boolean;
  continueCursor: string;
};
