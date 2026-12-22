"""POST /api/eval/token: mint a fresh throwaway user + bearer token for graders/evals."""
import secrets
import uuid

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import User
from ..schemas import EvalTokenIn, EvalTokenOut, UserOut
from ..security import create_token, hash_password

router = APIRouter(prefix="/eval", tags=["eval"])


@router.post("/token", response_model=EvalTokenOut)
def eval_token(body: EvalTokenIn | None = None, db: Session = Depends(get_db)):
    body = body or EvalTokenIn()
    tag = uuid.uuid4().hex[:12]
    user = User(
        name=f"Eval User {tag[:6]}", email=f"eval-{tag}@eval.twiggy.local",
        password_hash=hash_password(secrets.token_urlsafe(24)),  # nobody can log in with a password
        city=body.city, address=f"Eval address, {body.city}", diet=body.diet,
        allergens=body.allergens, budget=body.budget, is_eval_user=True,
    )
    db.add(user)
    db.commit()
    return EvalTokenOut(token=create_token(user.id), user_id=user.id, user=UserOut.model_validate(user))
