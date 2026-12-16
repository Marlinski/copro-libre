-- Position d'un sujet sur la maquette 3D (mètres locaux autour du bâtiment, z = hauteur).
ALTER TABLE tickets ADD COLUMN pin_x REAL, ADD COLUMN pin_y REAL, ADD COLUMN pin_z REAL;
