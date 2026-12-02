"""
Script to seed initial plan configurations in Firestore.
Run this script once to set up the plan configurations in the database.

Usage:
    python -m scripts.seed_plan_configs
"""
import sys
import os
from pathlib import Path

# Add parent directory to path
sys.path.insert(0, str(Path(__file__).parent.parent))

from firebase_admin import firestore, initialize_app, credentials
from datetime import datetime
import json
import firebase_admin

# Load environment variables
from dotenv import load_dotenv
load_dotenv()

# Import settings to get Firebase credentials path
from app.core.config import settings

# Initialize Firebase Admin
try:
    # Check if Firebase is already initialized
    firebase_admin.get_app()
    print("Firebase Admin already initialized")
except ValueError:
    # Initialize Firebase Admin with credentials
    if not settings.FIREBASE_CREDENTIALS_PATH:
        raise ValueError("FIREBASE_CREDENTIALS_PATH environment variable is not set. Please set it to the path of your Firebase service account key JSON file.")
    
    if not os.path.exists(settings.FIREBASE_CREDENTIALS_PATH):
        raise ValueError(f"Firebase credentials file not found at: {settings.FIREBASE_CREDENTIALS_PATH}")
    
    print(f"Initializing Firebase Admin with credentials from: {settings.FIREBASE_CREDENTIALS_PATH}")
    cred = credentials.Certificate(settings.FIREBASE_CREDENTIALS_PATH)
    initialize_app(cred)
    print("Firebase Admin initialized successfully")

# Get Firestore client
db = firestore.client()


def seed_plan_configs():
    """Seed plan configurations to Firestore"""
    
    plans_collection = db.collection('plan_configs')
    now = datetime.utcnow()
    
    # Basic Plan Configuration
    basic_plan = {
        'planName': 'Basic',
        'planType': 'basic',
        'price': 0,  # Free signup
        'priceDisplay': 'Free',
        'priceDetail': '$999 per report',
        'period': 'one-time',
        'creditsIncluded': 0,
        'creditTopUpPrice': 2500,  # $25 per credit (not available for Basic)
        'reportPrice': 99900,  # $999 per report
        'features': [
            {'text': 'Access to EPSA Platform', 'included': True},
            {'text': 'LeadGen (Find Parcel)', 'included': False},
            {'text': 'Constraints Map', 'included': True},
            {'text': 'Map Data Access', 'included': True},
            {'text': 'DDR Reports: $999/report', 'included': True},
            {'text': 'No credits included', 'included': False},
        ],
        'memberLimit': 1,
        'reportLimit': 0,  # 0 = unlimited (pay per report)
        'isActive': True,
        'isRecommended': False,
        'description': 'Pay only when you generate reports',
        'createdAt': now,
        'updatedAt': now
    }
    
    # Pro Plan Configuration
    pro_plan = {
        'planName': 'Pro',
        'planType': 'pro',
        'price': 499900,  # $4,999 in cents
        'priceDisplay': '$4,999',
        'priceDetail': '/year',
        'period': 'year',
        'creditsIncluded': 180,
        'creditTopUpPrice': 2500,  # $25 per credit
        'reportPrice': 0,  # Reports included in credits
        'features': [
            {'text': 'Everything in Basic', 'included': True},
            {'text': 'LeadGen (Find Parcel)', 'included': True},
            {'text': '180 Report Credits/year', 'included': True},
            {'text': 'Custom Logo in Reports', 'included': True},
            {'text': 'Priority Support', 'included': True},
            {'text': 'Due Diligence Reports', 'included': True},
            {'text': 'Multiple Users', 'included': False},
            {'text': 'Early Access to New Features', 'included': False},
        ],
        'memberLimit': 5,
        'reportLimit': 180,
        'isActive': True,
        'isRecommended': False,
        'description': '180 credits (~$28/report)',
        'createdAt': now,
        'updatedAt': now
    }
    
    # Premium Plan Configuration
    premium_plan = {
        'planName': 'Premium',
        'planType': 'premium',
        'price': 999900,  # $9,999 in cents
        'priceDisplay': '$9,999',
        'priceDetail': '/year',
        'period': 'year',
        'creditsIncluded': 360,
        'creditTopUpPrice': 2500,  # $25 per credit
        'reportPrice': 0,  # Reports included in credits
        'features': [
            {'text': 'Everything in Basic', 'included': True},
            {'text': '360 Report Credits/year', 'included': True},
            {'text': 'Custom Logo in Reports', 'included': True},
            {'text': 'Priority Support', 'included': True},
            {'text': 'Top-up: $25/credit', 'included': True},
        ],
        'memberLimit': 10,
        'reportLimit': 360,
        'isActive': True,
        'isRecommended': True,
        'description': '360 credits (~$28/report)',
        'createdAt': now,
        'updatedAt': now
    }
    
    # Enterprise Plan Configuration
    enterprise_plan = {
        'planName': 'Enterprise',
        'planType': 'enterprise',
        'price': 0,  # Custom pricing
        'priceDisplay': 'Custom',
        'priceDetail': 'Contact us for pricing',
        'period': 'year',
        'creditsIncluded': 0,  # Custom credits
        'creditTopUpPrice': 2500,  # $25 per credit
        'reportPrice': 0,  # Custom pricing
        'features': [
            {'text': 'Everything in Premium', 'included': True},
            {'text': 'Custom Credit Allocation', 'included': True},
            {'text': 'Custom Pricing', 'included': True},
            {'text': 'Dedicated Support', 'included': True},
            {'text': 'Custom Integrations', 'included': True},
        ],
        'memberLimit': 999,  # Unlimited
        'reportLimit': 0,  # Custom
        'isActive': True,
        'isRecommended': False,
        'description': 'Custom pricing and features for large organizations',
        'createdAt': now,
        'updatedAt': now
    }
    
    # Write to Firestore
    print("Seeding plan configurations...")
    
    plans_collection.document('basic').set(basic_plan)
    print("✓ Basic plan configured")
    
    plans_collection.document('pro').set(pro_plan)
    print("✓ Pro plan configured")
    
    plans_collection.document('premium').set(premium_plan)
    print("✓ Premium plan configured")
    
    plans_collection.document('enterprise').set(enterprise_plan)
    print("✓ Enterprise plan configured")
    
    print("\n✅ Plan configurations seeded successfully!")
    print("\nNote: Update Stripe Price IDs in Firestore or set environment variables:")
    print("  - STRIPE_PRO_PRICE_ID_SANDBOX (for testing)")
    print("  - STRIPE_PRO_PRICE_ID_LIVE (for production)")
    print("  - STRIPE_PREMIUM_PRICE_ID_SANDBOX (for testing)")
    print("  - STRIPE_PREMIUM_PRICE_ID_LIVE (for production)")




if __name__ == '__main__':
    print("=" * 60)
    print("EPSA Plan Configuration Seeder")
    print("=" * 60)
    print()
    
    seed_plan_configs()
    
    print("\n" + "=" * 60)
    print("✅ Plan configurations seeded successfully!")
    print("=" * 60)
    print("\nNext steps:")
    print("1. Update Stripe Price IDs in Firestore (plan_configs collection)")
    print("2. Set Stripe keys and Price IDs in environment variables:")
    print("   - STRIPE_SECRET_KEY / STRIPE_SECRET_KEY_LIVE")
    print("   - STRIPE_PUBLISHABLE_KEY / STRIPE_PUBLISHABLE_KEY_LIVE")
    print("   - STRIPE_WEBHOOK_SECRET / STRIPE_WEBHOOK_SECRET_LIVE")
    print("   - STRIPE_PREMIUM_PRICE_ID_SANDBOX / STRIPE_PREMIUM_PRICE_ID_LIVE")
    print("   - STRIPE_REPORT_PRICE_ID_SANDBOX / STRIPE_REPORT_PRICE_ID_LIVE")
    print("   - STRIPE_CREDIT_PRICE_ID_SANDBOX / STRIPE_CREDIT_PRICE_ID_LIVE")
    print("3. Set STRIPE_ENVIRONMENT env var to 'sandbox' or 'live'")
    print("4. Restart your backend server")

