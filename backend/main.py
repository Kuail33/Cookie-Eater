import os
from typing import Optional, Any, Dict
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv

from ai_service import ClaudeService

load_dotenv()

# --- Import the AI base model instance to use for all request ---
api_key = os.getenv("ANTHROPIC_API_KEY")
if not api_key:
    raise RuntimeError("ANTHROPIC_API_KEY not set in .env")

service = ClaudeService(api_key=api_key)

# --- FastAPI Imports and Credentials ---
app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# --- Required Request Types Implementation ---
class AnalyzeRequest(BaseModel):
    text: str
    language: Optional[str] = None


class TranslateRequest(BaseModel):
    audit: Dict[str, Any]
    language: str


# --- Rounting Requests ---

# App analyze and translate the auditted TOS
@app.post("/analyze")
async def analyze(request: AnalyzeRequest):
    try:   
        # call analyze_policy
        result = service.analyze_policy(request.text)

        # If a requested translation was provided, translate in the same call
        language = request.language or ""
        language = language.strip().lower()

        if language and language != "english":
            # redirect to translate result --> english
            translated = service.translate_audit(result, language)

            translated["safety_score"] = result["safety_score"]
            translated["score_desc"] = result["score_desc"]

            return translated

        return result

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


# App translate the auditted English analysis to supported languages
@app.post("/translate")
async def translate(request: TranslateRequest):
    try:
        language = request.language or ""
        language = language.strip().lower()

        if not language or language == "english":
            return request.audit

        # Call translate_audit to translate --> supported language
        translated = service.translate_audit(request.audit, language)

        translated["safety_score"] = request.audit.get("safety_score")
        translated["score_desc"] = request.audit.get("score_desc")

        return translated

    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))