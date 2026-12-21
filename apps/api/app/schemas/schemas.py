from pydantic import BaseModel, Field
from typing import Optional, List
from datetime import datetime

# Input DTOs
class TelegramLoginDto(BaseModel):
    initData: str

class UpdateProfileDto(BaseModel):
    displayName: Optional[str] = Field(None, min_length=1, max_length=50)
    bio: Optional[str] = Field(None, max_length=500)
    birthDate: Optional[str] = None
    country: Optional[str] = Field(None, max_length=100)
    city: Optional[str] = Field(None, max_length=100)
    locationVisibility: Optional[str] = None
    isVisible: Optional[bool] = None
    languageIds: Optional[List[int]] = None
    interestIds: Optional[List[int]] = None
    goalIds: Optional[List[int]] = None

class UpdateLocationDto(BaseModel):
    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)

class UpdateLocationSettingsDto(BaseModel):
    trackingEnabled: Optional[bool] = None
    trackingInterval: Optional[int] = Field(None, ge=60, le=3600)
    locationVisibility: Optional[str] = None

class CreateReportDto(BaseModel):
    targetUserId: int
    reason: str
    description: Optional[str] = None

class CreateConversationDto(BaseModel):
    targetUserId: int

class SendMessageDto(BaseModel):
    content: str = Field(..., min_length=1)

# Response Schemas (Envelopes)
class BaseEnvelope(BaseModel):
    pass
