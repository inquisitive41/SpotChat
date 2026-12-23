import enum
from datetime import datetime
from sqlalchemy import Table, Column, Integer, BigInteger, String, Float, DateTime, Boolean, ForeignKey, Enum, Index, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import declarative_base, relationship
from geoalchemy2 import Geometry

Base = declarative_base()

# Enums
class UserStatus(str, enum.Enum):
    ACTIVE = "ACTIVE"
    INACTIVE = "INACTIVE"
    DELETED = "DELETED"

class LocationVisibility(str, enum.Enum):
    HIDDEN = "HIDDEN"
    APPROXIMATE = "APPROXIMATE"
    EXACT = "EXACT"

class ReportReason(str, enum.Enum):
    SPAM = "SPAM"
    HARASSMENT = "HARASSMENT"
    FAKE_PROFILE = "FAKE_PROFILE"
    SCAM = "SCAM"
    INAPPROPRIATE_CONTENT = "INAPPROPRIATE_CONTENT"
    OTHER = "OTHER"

class ReportStatus(str, enum.Enum):
    PENDING = "PENDING"
    RESOLVED = "RESOLVED"

# Association Tables for Profile relations
profile_languages = Table(
    'ProfileLanguage',
    Base.metadata,
    Column('profileId', Integer, ForeignKey('Profile.id', ondelete='CASCADE'), primary_key=True),
    Column('languageId', Integer, ForeignKey('Language.id', ondelete='CASCADE'), primary_key=True)
)

profile_interests = Table(
    'ProfileInterest',
    Base.metadata,
    Column('profileId', Integer, ForeignKey('Profile.id', ondelete='CASCADE'), primary_key=True),
    Column('interestId', Integer, ForeignKey('Interest.id', ondelete='CASCADE'), primary_key=True)
)

profile_goals = Table(
    'ProfileGoal',
    Base.metadata,
    Column('profileId', Integer, ForeignKey('Profile.id', ondelete='CASCADE'), primary_key=True),
    Column('goalId', Integer, ForeignKey('Goal.id', ondelete='CASCADE'), primary_key=True)
)

class User(Base):
    __tablename__ = "User"

    id = Column(Integer, primary_key=True, autoincrement=True)
    telegramId = Column(BigInteger, unique=True, nullable=False, index=True)
    username = Column(String, nullable=True)
    firstName = Column(String, nullable=False)
    lastName = Column(String, nullable=True)
    avatarUrl = Column(String, nullable=True)
    status = Column(Enum(UserStatus), default=UserStatus.ACTIVE, nullable=False)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    updatedAt = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)
    lastSeenAt = Column(DateTime, default=datetime.utcnow, nullable=False)

    # Relationships
    profile = relationship("Profile", back_populates="user", uselist=False, cascade="all, delete-orphan")
    locations = relationship("Location", back_populates="user", cascade="all, delete-orphan")

class Profile(Base):
    __tablename__ = "Profile"

    id = Column(Integer, primary_key=True, autoincrement=True)
    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), unique=True, nullable=False)
    displayName = Column(String, nullable=False)
    bio = Column(String, nullable=True)
    birthDate = Column(DateTime, nullable=True)
    country = Column(String, nullable=True)
    city = Column(String, nullable=True)
    locationVisibility = Column(Enum(LocationVisibility), default=LocationVisibility.HIDDEN, nullable=False)
    isVisible = Column(Boolean, default=True, nullable=False)
    trackingEnabled = Column(Boolean, default=False, nullable=False)
    trackingInterval = Column(Integer, default=300, nullable=False)
    trackingStartedAt = Column(DateTime, nullable=True)
    trackingStoppedAt = Column(DateTime, nullable=True)
    # Added by app/database/migrations.py
    notifyMessages = Column(Boolean, default=True, server_default=text("true"), nullable=False)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    updatedAt = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    # Relationships
    user = relationship("User", back_populates="profile")
    languages = relationship("Language", secondary=profile_languages, back_populates="profiles")
    interests = relationship("Interest", secondary=profile_interests, back_populates="profiles")
    goals = relationship("Goal", secondary=profile_goals, back_populates="profiles")

class Language(Base):
    __tablename__ = "Language"

    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)

    # Relationships
    profiles = relationship("Profile", secondary=profile_languages, back_populates="languages")

class Interest(Base):
    __tablename__ = "Interest"

    id = Column(Integer, primary_key=True, autoincrement=True)
    name = Column(String, unique=True, nullable=False)
    category = Column(String, nullable=False)

    # Relationships
    profiles = relationship("Profile", secondary=profile_interests, back_populates="interests")

class Goal(Base):
    __tablename__ = "Goal"

    id = Column(Integer, primary_key=True, autoincrement=True)
    code = Column(String, unique=True, nullable=False)
    name = Column(String, nullable=False)

    # Relationships
    profiles = relationship("Profile", secondary=profile_goals, back_populates="goals")

class Location(Base):
    __tablename__ = "Location"

    id = Column(Integer, primary_key=True, autoincrement=True)
    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), nullable=False, index=True)
    latitude = Column(Float, nullable=False)
    longitude = Column(Float, nullable=False)
    recordedAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    
    # PostGIS geometry column
    geom = Column(Geometry(geometry_type='POINT', srid=4326), nullable=True)

    # Relationships
    user = relationship("User", back_populates="locations")

# Create spatial GIST index on Location.geom
Index("Location_geom_idx", Location.geom, postgresql_using="gist")

class Favorite(Base):
    __tablename__ = "Favorite"

    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    targetUserId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    recordedAt = Column(DateTime, default=datetime.utcnow, nullable=False)

class Block(Base):
    __tablename__ = "Block"

    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    blockedUserId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    recordedAt = Column(DateTime, default=datetime.utcnow, nullable=False)

class Report(Base):
    __tablename__ = "Report"

    id = Column(Integer, primary_key=True, autoincrement=True)
    reporterId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), nullable=False)
    targetUserId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), nullable=False)
    reason = Column(Enum(ReportReason), nullable=False)
    description = Column(String, nullable=True)
    status = Column(Enum(ReportStatus), default=ReportStatus.PENDING, nullable=False)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    resolvedAt = Column(DateTime, nullable=True)

class Conversation(Base):
    __tablename__ = "Conversation"

    id = Column(Integer, primary_key=True, autoincrement=True)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    updatedAt = Column(DateTime, default=datetime.utcnow, onupdate=datetime.utcnow, nullable=False)

    participants = relationship("ConversationParticipant", back_populates="conversation", cascade="all, delete-orphan")
    messages = relationship("Message", back_populates="conversation", cascade="all, delete-orphan")

class ConversationParticipant(Base):
    __tablename__ = "ConversationParticipant"

    conversationId = Column(Integer, ForeignKey("Conversation.id", ondelete="CASCADE"), primary_key=True)
    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    joinedAt = Column(DateTime, default=datetime.utcnow, nullable=False)

    conversation = relationship("Conversation", back_populates="participants")
    user = relationship("User")

class Message(Base):
    __tablename__ = "Message"

    id = Column(Integer, primary_key=True, autoincrement=True)
    conversationId = Column(Integer, ForeignKey("Conversation.id", ondelete="CASCADE"), nullable=False, index=True)
    senderId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), nullable=False)
    content = Column(String, nullable=False)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    readAt = Column(DateTime, nullable=True)
    # Added by app/database/migrations.py
    type = Column(String(16), nullable=False, default="text", server_default="text")
    replyToId = Column(Integer, ForeignKey("Message.id", ondelete="SET NULL"), nullable=True)
    editedAt = Column(DateTime, nullable=True)
    deletedAt = Column(DateTime, nullable=True)
    deliveredAt = Column(DateTime, nullable=True)
    updatedAt = Column(DateTime, default=datetime.utcnow, nullable=False)
    attachment = Column(JSONB, nullable=True)

    conversation = relationship("Conversation", back_populates="messages")
    sender = relationship("User")

class MessageReaction(Base):
    __tablename__ = "MessageReaction"

    messageId = Column(Integer, ForeignKey("Message.id", ondelete="CASCADE"), primary_key=True)
    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    emoji = Column(String(16), nullable=False)
    createdAt = Column(DateTime, default=datetime.utcnow, nullable=False)

class LiveStream(Base):
    """A live broadcast; added by app/database/migrations.py"""
    __tablename__ = "LiveStream"

    id = Column(Integer, primary_key=True, autoincrement=True)
    hostId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), nullable=False)
    title = Column(String(100), nullable=False, default="")
    roomName = Column(String(64), nullable=False, unique=True)
    status = Column(String(16), nullable=False, default="LIVE")
    startedAt = Column(DateTime, nullable=False, default=datetime.utcnow)
    endedAt = Column(DateTime, nullable=True)
    lastHeartbeatAt = Column(DateTime, nullable=False, default=datetime.utcnow)
    viewers = Column(Integer, nullable=False, default=0)
    peakViewers = Column(Integer, nullable=False, default=0)

class LiveStreamBan(Base):
    """A viewer the host removed from a stream"""
    __tablename__ = "LiveStreamBan"

    streamId = Column(Integer, ForeignKey("LiveStream.id", ondelete="CASCADE"), primary_key=True)
    userId = Column(Integer, ForeignKey("User.id", ondelete="CASCADE"), primary_key=True)
    createdAt = Column(DateTime, nullable=False, default=datetime.utcnow)
