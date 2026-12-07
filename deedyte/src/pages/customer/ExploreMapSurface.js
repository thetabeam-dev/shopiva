import { useEffect, useRef, useState } from 'react';
import {
  Image,
  Platform,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import MapView, { Marker, PROVIDER_GOOGLE } from 'react-native-maps';

const DEFAULT_REGION = {
  latitude: 9.082,
  longitude: 8.6753,
  latitudeDelta: 8,
  longitudeDelta: 8,
};

/**
 * Native Explore Map surface (react-native-maps).
 * Android uses Google Maps tiles (API key already in the app manifest).
 * Implements the mapApiRef contract used by useExploreMapController.
 */
export default function ExploreMapSurface({
  mapApiRef,
  mapRegion,
  setMapRegion,
  visibleShops,
  showMe,
  savedCoord,
  sheetExpanded,
  notifyMapReady,
  openShop,
}) {
  const mapRef = useRef(null);
  const [interactive, setInteractive] = useState(true);
  const [tracksViewChanges, setTracksViewChanges] = useState(true);
  const [mapSize, setMapSize] = useState({ width: 0, height: 0 });
  const regionRef = useRef(mapRegion || DEFAULT_REGION);

  useEffect(() => {
    if (mapRegion) regionRef.current = mapRegion;
  }, [mapRegion]);

  useEffect(() => {
    mapApiRef.current = {
      moveToRegion: (region) => {
        if (!region) return;
        regionRef.current = region;
        mapRef.current?.animateToRegion(region, 280);
      },
      zoomByFactor: (factor) => {
        const current = regionRef.current || DEFAULT_REGION;
        const next = {
          ...current,
          latitudeDelta: Math.min(40, Math.max(0.002, current.latitudeDelta * factor)),
          longitudeDelta: Math.min(40, Math.max(0.002, current.longitudeDelta * factor)),
        };
        regionRef.current = next;
        setMapRegion(next);
        mapRef.current?.animateToRegion(next, 200);
      },
      setInteractive: (on) => setInteractive(Boolean(on)),
      renderPins: () => {},
    };
  }, [mapApiRef, setMapRegion]);

  useEffect(() => {
    setInteractive(!sheetExpanded);
  }, [sheetExpanded]);

  useEffect(() => {
    setTracksViewChanges(true);
    const timer = setTimeout(() => setTracksViewChanges(false), 800);
    return () => clearTimeout(timer);
  }, [visibleShops, showMe, savedCoord]);

  const initialRegion = mapRegion || DEFAULT_REGION;
  const mapReady = mapSize.width > 0 && mapSize.height > 0;

  return (
    <View
      style={styles.root}
      collapsable={false}
      onLayout={(event) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) setMapSize({ width, height });
      }}
    >
      {mapReady ? (
        <MapView
          ref={mapRef}
          provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
          style={{ width: mapSize.width, height: mapSize.height }}
          initialRegion={initialRegion}
          onMapReady={notifyMapReady}
          onRegionChangeComplete={(region) => {
            regionRef.current = region;
            setMapRegion({
              latitude: region.latitude,
              longitude: region.longitude,
              latitudeDelta: region.latitudeDelta,
              longitudeDelta: region.longitudeDelta,
            });
          }}
          scrollEnabled={interactive}
          zoomEnabled={interactive}
          rotateEnabled={false}
          pitchEnabled={false}
          showsCompass={false}
          showsPointsOfInterest={false}
          showsBuildings={false}
          toolbarEnabled={false}
          moveOnMarkerPress={false}
          mapType="standard"
        >
          {(visibleShops || []).map(({ shop, coordinate }) => {
            if (!coordinate) return null;
            const name = String(shop?.name || 'Shop').trim() || 'Shop';
            const letterMatch = name.match(/[A-Za-z0-9]/);
            const letter = (letterMatch?.[0] || '?').toUpperCase();
            const rawLogo = String(shop?.logo ?? '').trim();
            const logo = /^https?:\/\//i.test(rawLogo) ? rawLogo : '';
            return (
              <Marker
                key={`shop-${shop.id}`}
                coordinate={coordinate}
                onPress={() => openShop(shop)}
                tracksViewChanges={tracksViewChanges}
                anchor={{ x: 0.5, y: 0.5 }}
              >
                <View style={styles.pin}>
                  {logo ? (
                    <Image source={{ uri: logo }} style={styles.pinImage} />
                  ) : (
                    <Text style={styles.pinLetter}>{letter}</Text>
                  )}
                </View>
              </Marker>
            );
          })}

          {showMe && savedCoord ? (
            <Marker
              coordinate={savedCoord}
              tracksViewChanges={tracksViewChanges}
              anchor={{ x: 0.5, y: 0.5 }}
              zIndex={1000}
            >
              <View style={styles.you}>
                <View style={styles.youDot} />
              </View>
            </Marker>
          ) : null}
        </MapView>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#E7EEF2',
  },
  pin: {
    width: 40,
    height: 40,
    borderRadius: 20,
    overflow: 'hidden',
    backgroundColor: '#E8F5F1',
    borderWidth: 2,
    borderColor: '#00926E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pinImage: {
    width: '100%',
    height: '100%',
  },
  pinLetter: {
    fontSize: 16,
    fontWeight: '800',
    color: '#00926E',
  },
  you: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(26,115,232,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  youDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: '#1A73E8',
    borderWidth: 2,
    borderColor: '#FFFFFF',
  },
});
