import React, { FC, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Image,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
} from 'react-native';
import { StackScreenProps } from '@react-navigation/stack';
import DatePicker from 'react-native-date-picker';
import moment from 'moment';
import {
  ADJUSTMENT_REASON_MAX,
  ADJUSTMENT_REASON_MIN,
  DashboardStackParamList,
  ONSITE_MINIMUM_MINUTES,
} from '@app/types';
import { Colors, Fonts, Icons, Images } from '@app/themes';
import { normalize } from '@app/utils/orientation';
import { hexToRGB } from '@app/utils/helpers';
import { isIos } from '@app/utils/helpers/Validation';
import MyStatusBar from '@app/utils/helpers/MyStatusBar';
import Header from '@app/components/common/Header';
import Button from '@app/components/common/Button';
import TextInput from '@app/components/common/TextInput';
import CustomImageFilePicker from '@app/components/common/CustomImageFilePicker';
import KeyboardAvoidingTemplate from '@app/components/template/KeyboardAvoidingTemplate';
import { goBack } from '@app/navigation/RootNaivgation';
import { useAppDispatch, useAppSelector } from '@app/store';
import {
  resetDefaults_interpreterSession,
  submitSessionAdjustmentRequest,
} from '@app/store/slice/interpreterSession.slice';

const { width } = Dimensions.get('screen');

type Props = StackScreenProps<DashboardStackParamList, 'AdjustSession'>;

type PickedFile = { name: string; uri: string; type: string };

const formatDuration = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return `${h}h ${m}m`;
  if (h) return `${h}h`;
  return `${m}m`;
};

const formatDateTime = (d: Date | string) =>
  moment(d).local().format('ddd, DD MMM YYYY · hh:mm A');

const AdjustSession: FC<Props> = ({ route }) => {
  const {
    sessionId,
    sessionRef,
    bookedStart,
    bookedEnd,
    isOnSite,
    adjustmentWindowEndsAt,
    requestWillGoToAdmin,
  } = route.params;

  const dispatch = useAppDispatch();
  const { status, loading } = useAppSelector(state => state.interpreterSession);

  const [actualStart, setActualStart] = useState<Date>(new Date(bookedStart));
  const [actualEnd, setActualEnd] = useState<Date>(new Date(bookedEnd));
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const [reason, setReason] = useState('');
  const [attachment, setAttachment] = useState<PickedFile | null>(null);
  const [isPickerVisible, setIsPickerVisible] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [attempted, setAttempted] = useState(false);

  const bookedMinutes = useMemo(
    () =>
      Math.max(
        0,
        Math.round(
          (new Date(bookedEnd).getTime() - new Date(bookedStart).getTime()) /
            60000,
        ),
      ),
    [bookedStart, bookedEnd],
  );

  const actualMinutes = useMemo(
    () => Math.round((actualEnd.getTime() - actualStart.getTime()) / 60000),
    [actualStart, actualEnd],
  );

  const billableMinutes = isOnSite
    ? Math.max(actualMinutes, ONSITE_MINIMUM_MINUTES)
    : actualMinutes;

  const windowClosed =
    !!adjustmentWindowEndsAt &&
    Date.now() > new Date(adjustmentWindowEndsAt).getTime();

  const validationError = useMemo(() => {
    if (windowClosed) {
      return 'The 48-hour window to adjust this session has closed.';
    }
    if (actualMinutes <= 0) {
      return 'Actual end must be after actual start.';
    }
    if (actualEnd.getTime() > Date.now()) {
      return 'Actual end cannot be in the future.';
    }
    if (billableMinutes <= bookedMinutes) {
      return 'The reported time is not longer than the booked time. Adjustments can only add time.';
    }
    const trimmed = reason.trim();
    if (trimmed.length < ADJUSTMENT_REASON_MIN) {
      return `Please enter a reason (at least ${ADJUSTMENT_REASON_MIN} characters).`;
    }
    if (trimmed.length > ADJUSTMENT_REASON_MAX) {
      return `Reason must be ${ADJUSTMENT_REASON_MAX} characters or fewer.`;
    }
    return null;
  }, [
    windowClosed,
    actualMinutes,
    actualEnd,
    billableMinutes,
    bookedMinutes,
    reason,
  ]);

  useEffect(() => {
    if (!submitted) return;
    if (status === 'interpreterSession/submitSessionAdjustmentSuccess') {
      dispatch(resetDefaults_interpreterSession());
      goBack();
    } else if (status === 'interpreterSession/submitSessionAdjustmentFailure') {
      setSubmitted(false);
    }
  }, [status, submitted, dispatch]);

  const onSubmit = () => {
    if (loading) return;
    if (validationError) {
      setAttempted(true);
      return;
    }

    const formData = new FormData();
    formData.append('actual_start', actualStart.toISOString());
    formData.append('actual_end', actualEnd.toISOString());
    formData.append('reason', reason.trim());
    if (attachment?.uri) {
      formData.append('attachment', {
        uri: attachment.uri,
        type: attachment.type || 'image/jpeg',
        name: attachment.name || `adjustment-proof-${Date.now()}.jpg`,
      } as any);
    }

    setSubmitted(true);
    dispatch(submitSessionAdjustmentRequest({ id: sessionId, formData }));
  };

  const isImage = !!attachment?.type?.startsWith('image/');

  return (
    <View style={styles.container}>
      <Image
        source={Images.top_shape}
        resizeMode="contain"
        style={styles.topShape}
      />
      <MyStatusBar
        backgroundColor="transparent"
        barStyle="dark-content"
        translucent
      />
      <KeyboardAvoidingTemplate
        loaderEnable={loading}
        contentContainerStyle={styles.scrollContent}
      >
        <Header isBack isShowProfile={false} isShowName={false} />

        <View style={styles.headerRowStyle}>
          <Text style={styles.dashboardTitle}>
            Adjust <Text style={styles.boldText}>Time</Text>
          </Text>
        </View>

        <View style={styles.contentWrapper}>
          {requestWillGoToAdmin && (
            <View style={[styles.card, styles.noticeCard]}>
              <Text style={styles.noticeText}>
                This session already had an adjustment. A second request goes to
                the SpeakWide team for review instead of the client.
              </Text>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.sectionLabel}>
              Booked{sessionRef ? ` · ${sessionRef}` : ''}
            </Text>
            <Text style={styles.valueText}>
              {formatDateTime(bookedStart)} –{' '}
              {moment(bookedEnd).local().format('hh:mm A')}
            </Text>
            <Text style={styles.mutedText}>
              {formatDuration(bookedMinutes)}
            </Text>
          </View>

          <Text style={styles.sectionTitle}>What actually happened</Text>
          <View style={styles.card}>
            <TouchableOpacity
              style={styles.pickerRow}
              onPress={() => setPicker('start')}
              activeOpacity={0.7}
            >
              <Text style={styles.sectionLabel}>Actual start</Text>
              <Text style={styles.valueText}>
                {formatDateTime(actualStart)}
              </Text>
            </TouchableOpacity>
            <View style={styles.divider} />
            <TouchableOpacity
              style={styles.pickerRow}
              onPress={() => setPicker('end')}
              activeOpacity={0.7}
            >
              <Text style={styles.sectionLabel}>Actual end</Text>
              <Text style={styles.valueText}>{formatDateTime(actualEnd)}</Text>
            </TouchableOpacity>

            <View style={styles.previewRow}>
              <Text style={styles.sectionLabel}>Actual duration</Text>
              <Text style={styles.previewValue}>
                {actualMinutes > 0 ? formatDuration(actualMinutes) : '—'}
              </Text>
            </View>
            {isOnSite && (
              <Text style={styles.mutedText}>
                On-site sessions bill a 2-hour minimum
                {actualMinutes > 0 && actualMinutes < ONSITE_MINIMUM_MINUTES
                  ? ` (billed as ${formatDuration(billableMinutes)})`
                  : ''}
                .
              </Text>
            )}
          </View>

          <TextInput
            title="Reason for the adjustment"
            placeholder="e.g. The client asked me to stay for the second hearing"
            height={normalize(140)}
            width="100%"
            multiline
            paddingTop={normalize(10)}
            maxLength={ADJUSTMENT_REASON_MAX}
            bottomText={`${
              reason.trim().length
            }/${ADJUSTMENT_REASON_MAX} characters`}
            value={reason}
            onChangeText={setReason}
          />

          <Text style={styles.sectionTitle}>
            Proof <Text style={styles.optionalText}>(optional)</Text>
          </Text>
          <Text style={styles.mutedText}>
            A photo of the sign-in sheet or a document showing the actual times.
          </Text>
          {attachment?.uri ? (
            <View style={styles.attachmentBox}>
              {isImage ? (
                <Image source={{ uri: attachment.uri }} style={styles.thumb} />
              ) : (
                <Image source={Icons.upload} style={styles.fileIcon} />
              )}
              <Text style={styles.attachmentName} numberOfLines={1}>
                {attachment.name || 'Attachment'}
              </Text>
              <TouchableOpacity
                onPress={() => setAttachment(null)}
                accessibilityLabel="Remove attachment"
              >
                <Image source={Icons.icon_cross} style={styles.removeIcon} />
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              activeOpacity={0.7}
              style={styles.uploadBox}
              onPress={() => setIsPickerVisible(true)}
            >
              <Image source={Icons.upload} style={styles.fileIcon} />
              <Text style={styles.uploadText}>Add photo or document</Text>
              <Text style={styles.mutedText}>(Max 15MB)</Text>
            </TouchableOpacity>
          )}

          {!!validationError && (attempted || windowClosed) && (
            <Text style={styles.errorText}>{validationError}</Text>
          )}

          <Button
            title={requestWillGoToAdmin ? 'Send to Admin' : 'Send to client'}
            onPress={onSubmit}
            disabled={windowClosed || loading}
            width="100%"
            marginTop={normalize(16)}
          />
        </View>
      </KeyboardAvoidingTemplate>

      {picker && (
        <DatePicker
          modal
          open
          mode="datetime"
          date={picker === 'start' ? actualStart : actualEnd}
          maximumDate={new Date()}
          onConfirm={date => {
            if (picker === 'start') {
              setActualStart(date);
            } else {
              setActualEnd(date);
            }
            setPicker(null);
          }}
          onCancel={() => setPicker(null)}
        />
      )}

      <CustomImageFilePicker
        visible={isPickerVisible}
        onClose={() => setIsPickerVisible(false)}
        onSelect={(_, __, file) => {
          if (!file?.uri) return;
          setAttachment({
            name: file.name || '',
            uri: file.uri,
            type: file.type || 'image/jpeg',
          });
        }}
      />
    </View>
  );
};

export default React.memo(AdjustSession);

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.ceramic,
  },
  topShape: {
    height: normalize(340),
    width,
    position: 'absolute',
    top: 0,
  },
  scrollContent: {
    paddingBottom: normalize(40),
  },
  headerRowStyle: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: normalize(15),
    marginTop: normalize(10),
  },
  dashboardTitle: {
    fontFamily: Fonts.Manrope_Regular,
    color: Colors.night_blue,
    fontSize: normalize(20),
  },
  boldText: {
    fontFamily: Fonts.Manrope_Bold,
  },
  contentWrapper: {
    marginTop: normalize(20),
    paddingHorizontal: normalize(15),
  },
  card: {
    backgroundColor: Colors.white,
    padding: normalize(12),
    borderRadius: normalize(12),
    marginBottom: normalize(15),
    shadowColor: hexToRGB(Colors.black, isIos() ? 0.5 : 0.5),
    shadowOpacity: 0.1,
    shadowOffset: { width: 0, height: 4 },
    shadowRadius: 3,
    elevation: 4,
  },
  noticeCard: {
    backgroundColor: '#F6F0FF',
  },
  noticeText: {
    fontFamily: Fonts.Inter_Regular,
    fontSize: normalize(11.5),
    color: Colors.night_blue,
    lineHeight: normalize(17),
  },
  sectionTitle: {
    fontSize: normalize(14),
    fontFamily: Fonts.Inter_SemiBold,
    color: Colors.night_blue,
    marginBottom: normalize(6),
  },
  optionalText: {
    fontFamily: Fonts.Inter_Regular,
    color: '#9EA0A4',
    fontSize: normalize(12),
  },
  sectionLabel: {
    fontSize: normalize(10),
    fontFamily: Fonts.Inter_Regular,
    color: '#9EA0A4',
    marginBottom: normalize(4),
  },
  valueText: {
    fontSize: normalize(12),
    fontFamily: Fonts.Inter_Medium,
    color: Colors.night_blue,
  },
  mutedText: {
    fontSize: normalize(10.5),
    fontFamily: Fonts.Inter_Regular,
    color: '#535353',
    marginTop: normalize(4),
  },
  pickerRow: {
    paddingVertical: normalize(6),
  },
  divider: {
    height: 1,
    backgroundColor: '#EFEFEF',
    marginVertical: normalize(6),
  },
  previewRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: normalize(10),
    paddingTop: normalize(10),
    borderTopWidth: 1,
    borderTopColor: '#EFEFEF',
  },
  previewValue: {
    fontSize: normalize(14),
    fontFamily: Fonts.Inter_SemiBold,
    color: Colors.purple,
  },
  uploadBox: {
    marginTop: normalize(8),
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#D0B3FF',
    borderRadius: normalize(12),
    backgroundColor: Colors.white,
    alignItems: 'center',
    paddingVertical: normalize(16),
  },
  uploadText: {
    marginTop: normalize(6),
    fontFamily: Fonts.Inter_Medium,
    fontSize: normalize(12),
    color: Colors.purple,
  },
  attachmentBox: {
    marginTop: normalize(8),
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.white,
    borderRadius: normalize(12),
    padding: normalize(10),
  },
  thumb: {
    width: normalize(48),
    height: normalize(48),
    borderRadius: normalize(8),
    marginRight: normalize(10),
  },
  fileIcon: {
    width: normalize(28),
    height: normalize(28),
    tintColor: Colors.purple,
  },
  attachmentName: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: normalize(8),
    fontFamily: Fonts.Inter_Regular,
    fontSize: normalize(12),
    color: Colors.night_blue,
  },
  removeIcon: {
    width: normalize(24),
    height: normalize(24),
  },
  errorText: {
    marginTop: normalize(14),
    fontFamily: Fonts.Inter_Regular,
    fontSize: normalize(11.5),
    color: '#D93025',
  },
});
