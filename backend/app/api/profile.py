from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import User
from ..schemas import ProfileUpdateIn, UserOut
from ..security import current_user

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("", response_model=dict[str, UserOut])
def get_profile(user: User = Depends(current_user)):
    return {"user": UserOut.model_validate(user)}


@router.put("", response_model=dict[str, UserOut])
def update_profile(body: ProfileUpdateIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    for field, value in body.model_dump(exclude_unset=True).items():
        setattr(user, field, value)
    db.merge(user)
    db.commit()
    return {"user": UserOut.model_validate(user)}
