"""Pydantic request/response models for the REST API."""
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator

from .domain.diet import normalize_allergens
from .domain.eta import normalize_city

Diet = Literal["veg", "jain", "eggetarian", "nonveg"]


class _ProfileFields(BaseModel):
    @field_validator("allergens", check_fields=False)
    @classmethod
    def _norm_allergens(cls, v):
        return None if v is None else normalize_allergens(v)

    @field_validator("city", check_fields=False)
    @classmethod
    def _norm_city(cls, v):
        return normalize_city(v)


class RegisterIn(_ProfileFields):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)
    city: str | None = None
    address: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: Diet = "nonveg"
    allergens: list[str] = Field(default_factory=list)
    budget: int | None = Field(default=None, ge=0)


class LoginIn(BaseModel):
    email: EmailStr
    password: str


class ProfileUpdateIn(_ProfileFields):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    city: str | None = None
    address: str | None = None
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    diet: Diet | None = None
    allergens: list[str] | None = None
    budget: int | None = Field(default=None, ge=0)


class EvalTokenIn(_ProfileFields):
    diet: Diet = "nonveg"
    allergens: list[str] = Field(default_factory=list)
    city: str = "Bengaluru"
    budget: int | None = Field(default=None, ge=0)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: str
    name: str
    email: str
    city: str | None
    address: str | None
    lat: float | None
    lng: float | None
    diet: str
    allergens: list[str]
    budget: int | None


class AuthOut(BaseModel):
    token: str
    user: UserOut


class EvalTokenOut(BaseModel):
    token: str
    user_id: str
    user: UserOut
