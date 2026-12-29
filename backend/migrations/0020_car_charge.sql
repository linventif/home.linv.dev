-- What the plug of a parked electric car says: 'charging', 'charged', or NULL when nobody said anything since it came back.
ALTER TABLE cars ADD COLUMN charge TEXT CHECK (charge IN ('charging', 'charged'));
ALTER TABLE cars ADD COLUMN charge_at TEXT;

-- Cars whose last driver plugged them in, and that nobody took since.
UPDATE cars SET charge = 'charging', charge_at = (
    SELECT returned_at FROM car_trips WHERE car_id = cars.id AND status = 'done' ORDER BY returned_at DESC LIMIT 1
)
WHERE is_electric = 1
  AND NOT EXISTS (SELECT 1 FROM car_trips WHERE car_id = cars.id AND status = 'ongoing')
  AND (SELECT charge_status FROM car_trips WHERE car_id = cars.id AND status = 'done' ORDER BY returned_at DESC LIMIT 1) = 'charging';
