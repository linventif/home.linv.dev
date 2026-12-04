-- Motorisation et état de l'énergie déclaré à chaque retour.
-- Les anciens trajets gardent un état inconnu : fuel_low = 0 ne signifie pas plein fait.
ALTER TABLE cars ADD COLUMN is_electric INTEGER NOT NULL DEFAULT 0 CHECK (is_electric IN (0, 1));

ALTER TABLE car_trips ADD COLUMN charge_status TEXT CHECK (charge_status IN ('needs_charge', 'charging', 'level'));
ALTER TABLE car_trips ADD COLUMN battery_percent INTEGER CHECK (battery_percent BETWEEN 0 AND 100);
ALTER TABLE car_trips ADD COLUMN fuel_full INTEGER CHECK (fuel_full IN (0, 1));
ALTER TABLE car_trips ADD COLUMN fuel_percent INTEGER CHECK (fuel_percent BETWEEN 0 AND 100);
