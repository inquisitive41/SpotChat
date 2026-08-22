export const SCORING_WEIGHTS = {
  SAME_CITY: 30,
  SAME_COUNTRY: 20,
  COMMON_LANGUAGE: 20, // Per common language
  COMMON_GOAL: 15,     // Per common goal
  COMMON_INTEREST: 10, // Per common interest
  RECENTLY_ACTIVE: 10, // If lastSeenAt within threshold
  NEARBY: 5,           // If distance <= 10000m (10km)
};
