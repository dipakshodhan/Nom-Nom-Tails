-- Pincodes we deliver to. Orders are only accepted for an address whose pincode is active here.
-- Admins manage these from the admin page (Delivery areas), so coverage can grow without a deploy.

CREATE TABLE serviceable_pincodes (
  id         TEXT PRIMARY KEY DEFAULT gen_random_uuid()::text,
  pincode    TEXT NOT NULL CHECK (pincode ~ '^[1-9][0-9]{5}$'),
  area_name  TEXT NOT NULL,
  localities TEXT[] NOT NULL DEFAULT '{}',
  zone       TEXT NOT NULL,
  latitude   DOUBLE PRECISION CHECK (latitude BETWEEN -90 AND 90),
  longitude  DOUBLE PRECISION CHECK (longitude BETWEEN -180 AND 180),
  is_active  BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX serviceable_pincodes_pincode_key ON serviceable_pincodes (pincode);
CREATE INDEX serviceable_pincodes_zone_idx ON serviceable_pincodes (zone);

-- Starting coverage: 26 Bengaluru pincodes. Coordinates are approximate area centres for the map.
-- ON CONFLICT DO NOTHING keeps this safe to re-run and never overwrites changes made in the admin page.
INSERT INTO serviceable_pincodes (pincode, area_name, localities, zone, latitude, longitude) VALUES
  ('562110', 'Devanahalli', ARRAY['Devanahalli Town and surrounding areas'], 'North & Airport Corridor', 13.2473, 77.712),
  ('560300', 'Kempegowda International Airport', ARRAY['Kempegowda International Airport (KIAL)', 'Airport Road belt'], 'North & Airport Corridor', 13.1986, 77.7066),
  ('562149', 'Bagaluru & Aerospace Park', ARRAY['Bagaluru', 'Sathanur', 'Chagalahatti', 'Gummanahalli', 'Marenahalli', 'Dasanayakanahalli', 'Bandikodigehalli', 'Aerospace Park belt', 'Mahadevakodigehalli', 'Mylanahalli', 'Huvinayakanahalli', 'Kannur', 'Mittaganahalli', 'Kadusonnappanahalli', 'Bellahalli Bande', 'Byrathibande'], 'North & Airport Corridor', 13.136, 77.67),
  ('562157', 'Chikkajala & Bettahalasur', ARRAY['Chikkajala', 'Bettahalasur', 'Doddajala', 'Hunasamaranahalli', 'Tarahunise', 'Vidyanagara', 'Kadiganahalli', 'Meenakunte Hosuru', 'Sonnappanahalli', 'Maranayakanahalli', 'Uttanahalli', 'Tarabanahalli', 'Kodagalahatti'], 'North & Airport Corridor', 13.165, 77.625),
  ('560063', 'Air Force Station Yelahanka', ARRAY['Air Force Station Yelahanka', 'BSF Campus Yelahanka'], 'North & Airport Corridor', 13.135, 77.607),
  ('560064', 'Yelahanka & Jakkur', ARRAY['Yelahanka', 'Yelahanka New Town', 'Singanayakanahalli', 'Nitte Meenakshi Institute of Technology (NMIT)', 'Govindapura', 'Rajanakunte', 'Avalahalli (Yelahanka)', 'CRPF Campus', 'Addiganahalli', 'Jakkur', 'Kogilu', 'Agrahara Layout', 'Attur Layout', 'Bellahalli'], 'North & Airport Corridor', 13.1007, 77.5963),
  ('560065', 'Yelahanka (GKVK)', ARRAY['Yelahanka (GKVK & Ambedkar Colony belt)'], 'North & Airport Corridor', 13.078, 77.577),
  ('560092', 'Sahakar Nagar & Amruthahalli', ARRAY['Sahakar Nagar', 'Amruthahalli', 'Kodigehalli', 'Byatarayanapura', 'Telecom Layout'], 'Core North & Northwest', 13.062, 77.588),
  ('560097', 'Vidyaranyapura', ARRAY['Vidyaranyapura', 'Tindlu', 'Doddabommasandra', 'MS Palya'], 'Core North & Northwest', 13.077, 77.556),
  ('560024', 'Hebbal', ARRAY['Hebbal', 'Hebbal Kempapura', 'Anand Nagar', 'Dasarahalli (Hebbal)'], 'Core North & Northwest', 13.0358, 77.597),
  ('560014', 'Jalahalli East', ARRAY['Jalahalli East'], 'Core North & Northwest', 13.048, 77.545),
  ('560013', 'Jalahalli Village', ARRAY['Jalahalli Village'], 'Core North & Northwest', 13.04, 77.53),
  ('560090', 'Abbigere', ARRAY['Abbigere'], 'Core North & Northwest', 13.07, 77.528),
  ('560094', 'Sanjaynagar & RMV 2nd Stage', ARRAY['Sanjaynagar', 'RMV 2nd Stage', 'Dollars Colony', 'Ashwath Nagar', 'Bhoopasandra', 'Geddalahalli', 'Lottegollahalli', 'Nagashettyhalli'], 'Southwest & Central-North', 13.035, 77.575),
  ('560054', 'Mathikere & BEL Road', ARRAY['Mathikere', 'MSRIT', 'BEL Road', 'Gokula Extension'], 'Southwest & Central-North', 13.033, 77.563),
  ('560022', 'Yeshwanthpur', ARRAY['Yeshwanthpur'], 'Southwest & Central-North', 13.023, 77.551),
  ('560003', 'Malleswaram', ARRAY['Malleswaram'], 'Southwest & Central-North', 13.003, 77.571),
  ('560055', 'Malleswaram West', ARRAY['Malleswaram West'], 'Southwest & Central-North', 13.006, 77.56),
  ('560080', 'Sadashivanagar', ARRAY['Sadashivanagar', 'RMV Extension (1st Stage)'], 'Southwest & Central-North', 13.007, 77.58),
  ('560012', 'IISc Campus', ARRAY['Indian Institute of Science (IISc) Campus'], 'Southwest & Central-North', 13.0219, 77.5671),
  ('560032', 'RT Nagar & Ganganagar', ARRAY['RT Nagar', 'Ganganagar', 'Sultanpalya', 'Manorayanapalya', 'Cholanayakanahalli', 'Kaval Byrasandra', 'Matadahalli'], 'Southwest & Central-North', 13.022, 77.595),
  ('560077', 'Thanisandra & Kothanur', ARRAY['Thanisandra', 'Kothanur', 'Narayanapura', 'Hegde Nagar', 'Sampigehalli', 'Chokkanahalli', 'Rachenahalli'], 'Northeast & East', 13.056, 77.633),
  ('560045', 'Nagavara & Manyata Tech Park', ARRAY['Nagavara', 'Manyata Tech Park', 'Arabic College', 'Venkateshapura', 'Govindapura', 'HBR Layout (5th Block)', 'KG Halli'], 'Northeast & East', 13.041, 77.62),
  ('560043', 'Banaswadi & Kalyan Nagar', ARRAY['Banaswadi', 'Kalyan Nagar', 'HRBR Layout', 'Kammanahalli', 'HBR Layout (1st–4th Blocks)', 'Hennur', 'Horamavu', 'Horamavu Agara', 'Kalkere', 'Kasturi Nagar'], 'Northeast & East', 13.014, 77.648),
  ('560084', 'Lingarajapuram & St. Thomas Town', ARRAY['Lingarajapuram', 'St. Thomas Town', 'Kadugondanahalli (parts)', 'HBR Layout (parts)'], 'Northeast & East', 13.015, 77.626),
  ('560016', 'Ramamurthy Nagar', ARRAY['Ramamurthy Nagar', 'Vijinapura'], 'Northeast & East', 13.013, 77.677)
ON CONFLICT (pincode) DO NOTHING;
