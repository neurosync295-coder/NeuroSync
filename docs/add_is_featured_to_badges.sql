-- SQL Migration: Add is_featured column to badges table
-- Run this in the Supabase SQL Editor (https://supabase.com/dashboard/project/wpluzesjitwmklpwvqlv/sql)

ALTER TABLE public.badges ADD COLUMN IF NOT EXISTS is_featured BOOLEAN DEFAULT false;
