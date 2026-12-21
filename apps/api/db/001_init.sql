-- Initial schema for an empty database. It mirrors app/models/models.py, which is
-- what the API queries (prisma/schema.prisma differs in column and enum names).
-- Runs in one transaction and aborts without changes if the tables already exist.
BEGIN;
SET LOCAL search_path = public, extensions;

CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;

CREATE TYPE userstatus AS ENUM ('ACTIVE', 'INACTIVE', 'DELETED');
CREATE TYPE locationvisibility AS ENUM ('HIDDEN', 'APPROXIMATE', 'EXACT');
CREATE TYPE reportreason AS ENUM ('SPAM', 'HARASSMENT', 'FAKE_PROFILE', 'SCAM', 'INAPPROPRIATE_CONTENT', 'OTHER');
CREATE TYPE reportstatus AS ENUM ('PENDING', 'RESOLVED');

CREATE TABLE "Conversation" (
    id SERIAL NOT NULL,
    "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "updatedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY (id)
);

CREATE TABLE "Goal" (
    id SERIAL NOT NULL,
    code VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (code)
);

CREATE TABLE "Interest" (
    id SERIAL NOT NULL,
    name VARCHAR NOT NULL,
    category VARCHAR NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (name)
);

CREATE TABLE "Language" (
    id SERIAL NOT NULL,
    code VARCHAR NOT NULL,
    name VARCHAR NOT NULL,
    PRIMARY KEY (id),
    UNIQUE (code)
);

CREATE TABLE "User" (
    id SERIAL NOT NULL,
    "telegramId" BIGINT NOT NULL,
    username VARCHAR,
    "firstName" VARCHAR NOT NULL,
    "lastName" VARCHAR,
    "avatarUrl" VARCHAR,
    status userstatus NOT NULL,
    "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "updatedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "lastSeenAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY (id)
);
CREATE UNIQUE INDEX "ix_User_telegramId" ON "User" ("telegramId");

CREATE TABLE "Block" (
    "userId" INTEGER NOT NULL,
    "blockedUserId" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY ("userId", "blockedUserId"),
    FOREIGN KEY("userId") REFERENCES "User" (id) ON DELETE CASCADE,
    FOREIGN KEY("blockedUserId") REFERENCES "User" (id) ON DELETE CASCADE
);

CREATE TABLE "ConversationParticipant" (
    "conversationId" INTEGER NOT NULL,
    "userId" INTEGER NOT NULL,
    "joinedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY ("conversationId", "userId"),
    FOREIGN KEY("conversationId") REFERENCES "Conversation" (id) ON DELETE CASCADE,
    FOREIGN KEY("userId") REFERENCES "User" (id) ON DELETE CASCADE
);

CREATE TABLE "Favorite" (
    "userId" INTEGER NOT NULL,
    "targetUserId" INTEGER NOT NULL,
    "recordedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY ("userId", "targetUserId"),
    FOREIGN KEY("userId") REFERENCES "User" (id) ON DELETE CASCADE,
    FOREIGN KEY("targetUserId") REFERENCES "User" (id) ON DELETE CASCADE
);

CREATE TABLE "Location" (
    id SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    latitude FLOAT NOT NULL,
    longitude FLOAT NOT NULL,
    "recordedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    geom geometry(POINT,4326),
    PRIMARY KEY (id),
    FOREIGN KEY("userId") REFERENCES "User" (id) ON DELETE CASCADE
);
CREATE INDEX "Location_geom_idx" ON "Location" USING gist (geom);
CREATE INDEX "ix_Location_userId" ON "Location" ("userId");

CREATE TABLE "Message" (
    id SERIAL NOT NULL,
    "conversationId" INTEGER NOT NULL,
    "senderId" INTEGER NOT NULL,
    content VARCHAR NOT NULL,
    "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "readAt" TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY("conversationId") REFERENCES "Conversation" (id) ON DELETE CASCADE,
    FOREIGN KEY("senderId") REFERENCES "User" (id) ON DELETE CASCADE
);
CREATE INDEX "ix_Message_conversationId" ON "Message" ("conversationId");

CREATE TABLE "Profile" (
    id SERIAL NOT NULL,
    "userId" INTEGER NOT NULL,
    "displayName" VARCHAR NOT NULL,
    bio VARCHAR,
    "birthDate" TIMESTAMP WITHOUT TIME ZONE,
    country VARCHAR,
    city VARCHAR,
    "locationVisibility" locationvisibility NOT NULL,
    "isVisible" BOOLEAN NOT NULL,
    "trackingEnabled" BOOLEAN NOT NULL,
    "trackingInterval" INTEGER NOT NULL,
    "trackingStartedAt" TIMESTAMP WITHOUT TIME ZONE,
    "trackingStoppedAt" TIMESTAMP WITHOUT TIME ZONE,
    "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "updatedAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    PRIMARY KEY (id),
    UNIQUE ("userId"),
    FOREIGN KEY("userId") REFERENCES "User" (id) ON DELETE CASCADE
);

CREATE TABLE "Report" (
    id SERIAL NOT NULL,
    "reporterId" INTEGER NOT NULL,
    "targetUserId" INTEGER NOT NULL,
    reason reportreason NOT NULL,
    description VARCHAR,
    status reportstatus NOT NULL,
    "createdAt" TIMESTAMP WITHOUT TIME ZONE NOT NULL,
    "resolvedAt" TIMESTAMP WITHOUT TIME ZONE,
    PRIMARY KEY (id),
    FOREIGN KEY("reporterId") REFERENCES "User" (id) ON DELETE CASCADE,
    FOREIGN KEY("targetUserId") REFERENCES "User" (id) ON DELETE CASCADE
);

CREATE TABLE "ProfileGoal" (
    "profileId" INTEGER NOT NULL,
    "goalId" INTEGER NOT NULL,
    PRIMARY KEY ("profileId", "goalId"),
    FOREIGN KEY("profileId") REFERENCES "Profile" (id) ON DELETE CASCADE,
    FOREIGN KEY("goalId") REFERENCES "Goal" (id) ON DELETE CASCADE
);

CREATE TABLE "ProfileInterest" (
    "profileId" INTEGER NOT NULL,
    "interestId" INTEGER NOT NULL,
    PRIMARY KEY ("profileId", "interestId"),
    FOREIGN KEY("profileId") REFERENCES "Profile" (id) ON DELETE CASCADE,
    FOREIGN KEY("interestId") REFERENCES "Interest" (id) ON DELETE CASCADE
);

CREATE TABLE "ProfileLanguage" (
    "profileId" INTEGER NOT NULL,
    "languageId" INTEGER NOT NULL,
    PRIMARY KEY ("profileId", "languageId"),
    FOREIGN KEY("profileId") REFERENCES "Profile" (id) ON DELETE CASCADE,
    FOREIGN KEY("languageId") REFERENCES "Language" (id) ON DELETE CASCADE
);

-- Keep Location.geom in sync with latitude/longitude
CREATE FUNCTION update_location_geom() RETURNS TRIGGER
LANGUAGE plpgsql SET search_path = public, extensions AS $$
BEGIN
    NEW.geom := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326);
    RETURN NEW;
END;
$$;
CREATE TRIGGER location_geom_trigger BEFORE INSERT OR UPDATE ON "Location"
FOR EACH ROW EXECUTE FUNCTION update_location_geom();

-- Supabase publishes the public schema through its REST API. With RLS on and no
-- policies, only the owner role used by this API can read or write the tables.
ALTER TABLE "Conversation" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Goal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Interest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Language" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Block" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ConversationParticipant" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Favorite" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Location" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Message" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Profile" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Report" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProfileGoal" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProfileInterest" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ProfileLanguage" ENABLE ROW LEVEL SECURITY;

-- Reference data (same values as prisma/seed.ts)
INSERT INTO "Language" (code, name) VALUES
    ('ru', 'Russian'),
    ('en', 'English'),
    ('es', 'Spanish'),
    ('de', 'German'),
    ('fr', 'French'),
    ('tr', 'Turkish'),
    ('zh', 'Chinese'),
    ('uz', 'Uzbek'),
    ('ar', 'Arabic');
INSERT INTO "Goal" (code, name) VALUES
    ('friendship', 'Friendship'),
    ('dating', 'Dating'),
    ('travel', 'Travel Partner'),
    ('language_exchange', 'Language Exchange'),
    ('local_help', 'Local Help / Guide'),
    ('business_networking', 'Business Networking'),
    ('sports', 'Sports & Activities'),
    ('events', 'Going to Events'),
    ('other', 'Other');
INSERT INTO "Interest" (name, category) VALUES
    ('travel', 'lifestyle'),
    ('music', 'hobbies'),
    ('movies', 'hobbies'),
    ('gaming', 'hobbies'),
    ('sport', 'health'),
    ('programming', 'tech'),
    ('startups', 'business'),
    ('photography', 'art'),
    ('food', 'lifestyle'),
    ('cars', 'lifestyle'),
    ('books', 'hobbies'),
    ('hiking', 'lifestyle'),
    ('nightlife', 'lifestyle'),
    ('culture', 'art');

COMMIT;
