-- ==============================================================================
-- BUTTERCUP EVENTS - SEED & DEMONSTRATION DATA
-- Clean, clearly-labeled demonstration records for testing financial & CRUD flows.
-- ==============================================================================

-- 1. Seed Categories (Uppercase Alphabetic Only)
INSERT INTO public.categories (name) VALUES
    ('SINGER'),
    ('SINGING'),
    ('STAGESINGER'),
    ('ANCHOR'),
    ('DJ'),
    ('MAGICIAN'),
    ('DANCER'),
    ('PHOTOGRAPHER')
ON CONFLICT (name) DO NOTHING;

-- 2. Seed Artists
INSERT INTO public.artists (name, phone, category, cost, city) VALUES
    ('Aarav Sharma', '9876543210', 'SINGER', 15000.00, 'Mumbai'),
    ('Rohan Verma', '9823456789', 'DJ', 12000.00, 'Pune'),
    ('Priya Sen', '9988776655', 'ANCHOR', 8000.00, 'Mumbai'),
    ('Vikram Malhotra', '9123456780', 'MAGICIAN', 10000.00, 'Delhi')
ON CONFLICT DO NOTHING;

-- 3. Seed Sample Event
INSERT INTO public.events (id, name, customer_name, customer_phone, event_date, location, budget, description, status)
VALUES
    ('a0000000-0000-0000-0000-000000000001', 'Ananya & Kabir Grand Wedding', 'Ananya Deshmukh', '9871122334', CURRENT_DATE + INTERVAL '5 days', 'The Grand Ballroom, Mumbai', 150000.00, 'Full wedding management including decor, sound, and artist coordination.', 'Upcoming'),
    ('a0000000-0000-0000-0000-000000000002', 'TechCorp Annual Gala 2026', 'Rajesh Gupta', '9988223344', CURRENT_DATE + INTERVAL '12 days', 'JW Marriott, Pune', 90000.00, 'Corporate celebration and award ceremony.', 'Upcoming')
ON CONFLICT DO NOTHING;

-- 4. Seed Services for Wedding Event
INSERT INTO public.event_services (id, event_id, service_name, cost_price, selling_price, quantity, description)
VALUES
    ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-000000000001', 'Live Singer Performance', 15000.00, 22000.00, 1, '3-hour live acoustic session by Aarav Sharma'),
    ('b0000000-0000-0000-0000-000000000002', 'Professional Photography & Cinematic Video', 25000.00, 35000.00, 1, 'Full day coverage with drone and album'),
    ('b0000000-0000-0000-0000-000000000003', 'Stage Sound & Lighting Setup', 18000.00, 26000.00, 1, 'Line array sound system and intelligent lighting')
ON CONFLICT DO NOTHING;

-- 5. Seed Expenses for Wedding Event
-- Note: Service-linked expense for Singer negotiated from 15,000 down to 14,000
-- Custom transport expense of 3,500
INSERT INTO public.event_expenses (event_id, expense_name, expense_amount, expense_date, description, expense_type, service_id)
VALUES
    ('a0000000-0000-0000-0000-000000000001', 'Live Singer (Negotiated Fee)', 14000.00, CURRENT_DATE + INTERVAL '2 days', 'Negotiated rate with artist manager', 'SERVICE_LINKED', 'b0000000-0000-0000-0000-000000000001'),
    ('a0000000-0000-0000-0000-000000000001', 'Sound Equipment Advance', 10000.00, CURRENT_DATE + INTERVAL '3 days', 'Initial vendor deposit', 'SERVICE_LINKED', 'b0000000-0000-0000-0000-000000000003'),
    ('a0000000-0000-0000-0000-000000000001', 'Crew Logistics & Generator Fuel', 3500.00, CURRENT_DATE + INTERVAL '5 days', 'Fuel for backup power and artist transit', 'CUSTOM', NULL)
ON CONFLICT DO NOTHING;

-- 6. Seed Self Feedback Note
INSERT INTO public.self_feedback (title, category, description)
VALUES
    ('Artist Negotiation Playbook', 'Artist Negotiation', 'Always bundle sound setup with the artist to negotiate a 10-15% package discount.'),
    ('Client Contract Refinement', 'Business Ideas', 'Require 50% advance before confirming dates on the calendar.')
ON CONFLICT DO NOTHING;
