import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import { ViewportQueryDto } from './dto/viewport-query.dto.js';
import { NearbyQueryDto } from './dto/nearby-query.dto.js';
import { SCORING_WEIGHTS } from './discovery.config.js';
import { ConfigService } from '@nestjs/config';

interface RawLocationRecord {
  id: number;
  userId: number;
  latitude: number;
  longitude: number;
  recordedAt: Date;
  displayName: string;
  bio: string | null;
  locationVisibility: 'HIDDEN' | 'APPROXIMATE' | 'EXACT';
  username: string | null;
  avatarUrl: string | null;
}

interface RawNearbyRecord extends RawLocationRecord {
  profileId: number;
  birthDate: Date | null;
  country: string | null;
  city: string | null;
  lastSeenAt: Date;
  distance: number; // in meters (from ST_Distance)
}

@Injectable()
export class DiscoveryService {
  private readonly onlineThresholdSeconds: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
  ) {
    this.onlineThresholdSeconds = this.configService.get<number>('ONLINE_THRESHOLD_SECONDS') || 300; // 5 min
  }

  /**
   * Search users within a map viewport, respecting privacy rules.
   */
  async findUsersInViewport(currentUserId: number, query: ViewportQueryDto) {
    const { west, south, east, north } = query;

    const locations = await this.prisma.$queryRaw<RawLocationRecord[]>`
      SELECT DISTINCT ON (l."userId")
        l.id,
        l."userId" as "userId",
        l.latitude,
        l.longitude,
        l."recordedAt" as "recordedAt",
        p."displayName" as "displayName",
        p.bio,
        p."locationVisibility" as "locationVisibility",
        u.username,
        u."avatarUrl" as "avatarUrl"
      FROM "Location" l
      JOIN "Profile" p ON l."userId" = p."userId"
      JOIN "User" u ON l."userId" = u.id
      WHERE p."isVisible" = true
        AND p."locationVisibility" != 'HIDDEN'
        AND u.status = 'ACTIVE'
        AND l.geom && ST_MakeEnvelope(${west}, ${south}, ${east}, ${north}, 4326)
        AND l."userId" != ${currentUserId}
        AND NOT EXISTS (
          SELECT 1 FROM "Block" b
          WHERE (b."userId" = ${currentUserId} AND b."blockedUserId" = l."userId")
             OR (b."userId" = l."userId" AND b."blockedUserId" = ${currentUserId})
        )
      ORDER BY l."userId", l."recordedAt" DESC
    `;

    const result = locations.map((loc) => {
      let lat = loc.latitude;
      let lng = loc.longitude;

      if (loc.locationVisibility === 'APPROXIMATE') {
        lat += this.getDeterministicShift(loc.userId, 'lat');
        lng += this.getDeterministicShift(loc.userId, 'lng');
      }

      return {
        id: loc.userId,
        username: loc.username,
        displayName: loc.displayName,
        bio: loc.bio,
        avatarUrl: loc.avatarUrl,
        latitude: lat,
        longitude: lng,
        locationVisibility: loc.locationVisibility,
        recordedAt: loc.recordedAt,
      };
    });

    return { data: result };
  }

  /**
   * Search users by radius/distance with filters and deterministic matchmaking score sorting.
   */
  async findNearbyUsers(currentUserId: number, query: NearbyQueryDto) {
    const {
      latitude,
      longitude,
      radius,
      languageId,
      goalId,
      interestId,
      onlineOnly,
      limit,
      offset,
    } = query;

    const radiusMeters = (radius || 10) * 1000;

    // Fetch current user's profile to compute overlaps in memory
    const currentUserProfile = await this.prisma.profile.findUnique({
      where: { userId: currentUserId },
      include: {
        languages: true,
        interests: true,
        goals: true,
      },
    });

    const userLangs = currentUserProfile?.languages.map((l: any) => l.languageId) || [];
    const userGoals = currentUserProfile?.goals.map((g: any) => g.goalId) || [];
    const userInterests = currentUserProfile?.interests.map((i: any) => i.interestId) || [];

    // PostGIS geo-query for users in radius. Uses ST_DWithin and calculates distance with ST_Distance.
    const candidates = await this.prisma.$queryRaw<RawNearbyRecord[]>`
      SELECT DISTINCT ON (l."userId")
        l.id,
        l."userId" as "userId",
        l.latitude,
        l.longitude,
        l."recordedAt" as "recordedAt",
        ST_Distance(
          l.geom,
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography
        ) AS distance,
        p.id as "profileId",
        p."displayName" as "displayName",
        p.bio,
        p."birthDate" as "birthDate",
        p.country,
        p.city,
        p."locationVisibility" as "locationVisibility",
        u.username,
        u."avatarUrl" as "avatarUrl",
        u."lastSeenAt" as "lastSeenAt"
      FROM "Location" l
      JOIN "Profile" p ON l."userId" = p."userId"
      JOIN "User" u ON l."userId" = u.id
      WHERE u.status = 'ACTIVE'
        AND p."isVisible" = true
        AND p."locationVisibility" != 'HIDDEN'
        AND l."userId" != ${currentUserId}
        AND ST_DWithin(
          l.geom,
          ST_SetSRID(ST_MakePoint(${longitude}, ${latitude}), 4326)::geography,
          ${radiusMeters}
        )
        AND NOT EXISTS (
          SELECT 1 FROM "Block" b
          WHERE (b."userId" = ${currentUserId} AND b."blockedUserId" = l."userId")
             OR (b."userId" = l."userId" AND b."blockedUserId" = ${currentUserId})
        )
      ORDER BY l."userId", l."recordedAt" DESC
    `;

    if (candidates.length === 0) {
      return { data: [], meta: { count: 0 } };
    }

    // Fetch profile relations for all candidate profiles to compute scores and filters
    const profileIds = candidates.map((c) => c.profileId);
    const profilesWithRelations = await this.prisma.profile.findMany({
      where: { id: { in: profileIds } },
      include: {
        languages: { include: { language: true } },
        interests: { include: { interest: true } },
        goals: { include: { goal: true } },
      },
    });

    const relationsMap = new Map(profilesWithRelations.map((p) => [p.id, p]));

    // Score and filter candidates in memory
    const scoredCandidates = candidates
      .map((c) => {
        const rels = relationsMap.get(c.profileId) as any;
        if (!rels) return null;

        const candidateLangs = rels.languages.map((l: any) => l.languageId);
        const candidateGoals = rels.goals.map((g: any) => g.goalId);
        const candidateInterests = rels.interests.map((i: any) => i.interestId);

        // Filter checks
        if (languageId && !candidateLangs.includes(languageId)) return null;
        if (goalId && !candidateGoals.includes(goalId)) return null;
        if (interestId && !candidateInterests.includes(interestId)) return null;

        const timeDiffSeconds = (Date.now() - c.lastSeenAt.getTime()) / 1000;
        const isOnline = timeDiffSeconds <= this.onlineThresholdSeconds;

        if (onlineOnly && !isOnline) return null;

        // Scoring math
        let score = 0;

        // Location scoring
        if (currentUserProfile?.city && c.city && currentUserProfile.city.toLowerCase() === c.city.toLowerCase()) {
          score += SCORING_WEIGHTS.SAME_CITY;
        } else if (currentUserProfile?.country && c.country && currentUserProfile.country.toLowerCase() === c.country.toLowerCase()) {
          score += SCORING_WEIGHTS.SAME_COUNTRY;
        }

        // Comm overlaps scoring
        const commonLangs = candidateLangs.filter((l: any) => userLangs.includes(l)).length;
        score += commonLangs * SCORING_WEIGHTS.COMMON_LANGUAGE;

        const commonGoals = candidateGoals.filter((g: any) => userGoals.includes(g)).length;
        score += commonGoals * SCORING_WEIGHTS.COMMON_GOAL;

        const commonInts = candidateInterests.filter((i: any) => userInterests.includes(i)).length;
        score += commonInts * SCORING_WEIGHTS.COMMON_INTEREST;

        // Online & proximity scoring
        if (isOnline) {
          score += SCORING_WEIGHTS.RECENTLY_ACTIVE;
        }
        if (c.distance <= 10000) {
          score += SCORING_WEIGHTS.NEARBY;
        }

        // Handle approximate coordinate shift
        let lat = c.latitude;
        let lng = c.longitude;
        if (c.locationVisibility === 'APPROXIMATE') {
          lat += this.getDeterministicShift(c.userId, 'lat');
          lng += this.getDeterministicShift(c.userId, 'lng');
        }

        return {
          id: c.userId,
          username: c.username,
          displayName: c.displayName,
          bio: c.bio,
          birthDate: c.birthDate,
          country: c.country,
          city: c.city,
          avatarUrl: c.avatarUrl,
          latitude: lat,
          longitude: lng,
          locationVisibility: c.locationVisibility,
          distance: c.distance,
          isOnline,
          score,
          languages: rels.languages.map((l: any) => ({ id: l.language.id, name: l.language.name })),
          interests: rels.interests.map((i: any) => ({ id: i.interest.id, name: i.interest.name })),
          goals: rels.goals.map((g: any) => ({ id: g.goal.id, name: g.goal.name })),
        };
      })
      .filter((c: any): c is NonNullable<typeof c> => c !== null);

    // Sort by score DESC, then by distance ASC
    scoredCandidates.sort((a: any, b: any) => {
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.distance - b.distance;
    });

    const paginatedList = scoredCandidates.slice(offset || 0, (offset || 0) + (limit || 20));

    return {
      data: paginatedList,
      meta: {
        total: scoredCandidates.length,
        offset: offset || 0,
        limit: limit || 20,
      },
    };
  }

  /**
   * Generates a deterministic shift between -0.005 and +0.005 degrees (~500m)
   */
  private getDeterministicShift(userId: number, type: 'lat' | 'lng'): number {
    const seed = type === 'lat' ? Math.sin(userId) * 10000 : Math.cos(userId) * 10000;
    const fraction = seed - Math.floor(seed);
    return (fraction - 0.5) * 0.01;
  }
}
