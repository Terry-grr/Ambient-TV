            <!-- TV top (lightest) -->
            <path
                android:fillColor="#FF8A9CC2"
                android:pathData="M116,222 L170,190 L414,190 L362,222 Z" />
            <!-- TV side (darkest) -->
            <path
                android:fillColor="#FF34415C"
                android:pathData="M362,222 L414,190 L414,366 L362,406 Z" />
            <!-- TV front (mid) -->
            <path
                android:fillColor="#FF4A5A7A"
                android:pathData="M116,222 H362 V406 H116 Z" />
            <!-- Screen sunset gradient -->
            <path android:pathData="M146,246 H336 V382 H146 Z">
                <aapt:attr name="android:fillColor">
                    <gradient
                        android:type="linear"
                        android:startX="146"
                        android:startY="246"
                        android:endX="146"
                        android:endY="382">
                        <item android:offset="0.0" android:color="#FFF6B58A" />
                        <item android:offset="0.55" android:color="#FFE0809A" />
                        <item android:offset="1.0" android:color="#FF8A6BB5" />
                    </gradient>
                </aapt:attr>
            </path>
            <!-- Clipped screen horizon elements -->
            <group>
                <clip-path android:pathData="M146,246 H336 V382 H146 Z" />
                <path
                    android:fillColor="#F2FDE7C8"
                    android:pathData="M288,274 A17,17 0 1 0 288,308 A17,17 0 1 0 288,274 Z" />
                <path
                    android:fillColor="#8CFDE7C8"
                    android:pathData="M202,273 H238 A6,6 0 0 1 244,279 A6,6 0 0 1 238,285 H202 A6,6 0 0 1 196,279 A6,6 0 0 1 202,273 Z" />
                <path
                    android:fillColor="#FF6A5A9E"
                    android:pathData="M146,338 Q190,299 236,329 Q282,359 336,317 V382 H146 Z" />
                <path
                    android:fillColor="#FF33295C"
                    android:pathData="M146,360 Q196,331 246,355 Q296,379 336,349 V382 H146 Z" />
            </group>
            <!-- Antennas -->
            <path
                android:fillColor="#00000000"
                android:strokeColor="#FF4A5A7A"
                android:strokeWidth="9"
                android:strokeLineCap="round"
                android:pathData="M248,200 L194,102" />
            <path
                android:fillColor="#00000000"
                android:strokeColor="#FF4A5A7A"
                android:strokeWidth="9"
                android:strokeLineCap="round"
                android:pathData="M276,200 L330,102" />
            <!-- Antenna base -->
            <path
                android:fillColor="#FF5F7096"
                android:pathData="M240,200 A22,6 0 1 0 284,200 A22,6 0 1 0 240,200 Z" />
