import axios from 'axios';
import { signInWithCustomToken } from 'firebase/auth';
import { auth } from '@/lib/firebase';

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

export interface PhoneAuthResponse {
  success: boolean;
  message: string;
  firebaseToken?: string;
  data?: {
    user?: {
      userId: string;
      phoneNumber: string;
      role?: string;
    };
  };
}

export const phoneAuthService = {
  async sendOTP(phoneNumber: string): Promise<PhoneAuthResponse> {
    try {
      const response = await axios.post(`${API_BASE_URL}/auth/phone-send-verification`, {
        phoneNumber: phoneNumber,
      });
      
      return response.data;
    } catch (error: any) {
      const detail = error.response?.data?.detail;
      const detailMessage = typeof detail === 'string' ? detail : detail?.message;
      throw new Error(detailMessage || error.response?.data?.message || 'Failed to send OTP');
    }
  },

  async verifyOTP(phoneNumber: string, verificationCode: string): Promise<PhoneAuthResponse> {
    try {
      const response = await axios.post(`${API_BASE_URL}/auth/phone-verify`, {
        phoneNumber: phoneNumber,
        verificationCode,
      });
      
      return response.data;
    } catch (error: any) {
      const detail = error.response?.data?.detail;
      const detailMessage = typeof detail === 'string' ? detail : detail?.message;
      throw new Error(detailMessage || error.response?.data?.message || 'Failed to verify OTP');
    }
  },

  async signInWithCustomToken(customToken: string) {
    try {
      const userCredential = await signInWithCustomToken(auth, customToken);
      
      // Get the ID token result to access custom claims
      
      return userCredential.user;
    } catch (error: any) {
      console.error('Firebase sign in error:', error);
      throw new Error(error.message || 'Failed to sign in with custom token');
    }
  }
}; 